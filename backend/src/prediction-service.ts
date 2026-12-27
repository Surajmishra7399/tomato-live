import { readFileSync, statSync } from 'node:fs';
import type { Pool } from 'pg';
import { distanceKm } from './geo.js';

type Model={features:string[];weights:number[];intercept:number;residual_p90?:number;metrics:Record<string,number>};
type Artifact={version:string;source:string;models:{eta?:Model|null;prep?:Model|null;delay?:Model|null;demand?:Record<string,Model>}};
let cached:Artifact|null=null,stamp=0;
export function artifact():Artifact|null {
  const path=process.env.ML_MODEL_PATH || new URL('../../ml/artifacts/current.json',import.meta.url);
  try {
    const modified=statSync(path).mtimeMs;
    if(modified!==stamp){cached=JSON.parse(readFileSync(path,'utf8')) as Artifact;stamp=modified;}
    return cached;
  } catch {cached=null;stamp=0;return null;}
}
export function modelValue(model:Model,features:Record<string,number>) {
  return model.intercept+model.features.reduce((sum,key,i)=>sum+model.weights[i]*(features[key]??0),0);
}
export function localFeatures(date:Date) {
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',hour:'numeric',hourCycle:'h23',weekday:'short'}).formatToParts(date);
  const day=parts.find(p=>p.type==='weekday')?.value||'Mon';
  return {hour:Number(parts.find(p=>p.type==='hour')?.value||0),weekday:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(day)};
}
export async function orderPrediction(pool:Pool,id:string) {
  const r=await pool.query(`SELECT o.created_at,o.status,r.latitude,r.longitude,o.customer_latitude,o.customer_longitude,
    (SELECT coalesce(sum(quantity),0) FROM order_items WHERE order_id=o.id) AS item_count,
    (SELECT count(*) FROM orders x WHERE x.restaurant_id=o.restaurant_id AND x.created_at<=o.created_at
      AND x.created_at>o.created_at-interval '1 hour') AS workload
    FROM orders o JOIN restaurants r ON r.id=o.restaurant_id WHERE o.id=$1`,[id]);
  if(!r.rowCount)return null;
  const o=r.rows[0],models=artifact()?.models;
  const features={distance_km:distanceKm(o.latitude,o.longitude,o.customer_latitude,o.customer_longitude)??0,
    item_count:Number(o.item_count),restaurant_orders_hour:Number(o.workload),...localFeatures(new Date(o.created_at))};
  const prep=Math.max(2,Math.round(models?.prep?modelValue(models.prep,features):8+features.item_count*2+Math.min(20,features.restaurant_orders_hour)));
  const eta=Math.max(5,Math.round(models?.eta?modelValue(models.eta,features):prep+8+features.distance_km*4));
  const range=Math.max(1,Math.round(models?.eta?.residual_p90??8));
  const probability=models?.delay?1/(1+Math.exp(-modelValue(models.delay,features))):null;
  const risk=probability==null?(eta>45?'HIGH':eta>35?'MEDIUM':'LOW'):probability>=.65?'HIGH':probability>=.35?'MEDIUM':'LOW';
  const elapsed=Math.max(0,Math.floor((Date.now()-new Date(o.created_at).getTime())/60000));
  return {eta:{predicted_eta_minutes:eta,remaining_minutes:o.status==='DELIVERED'?0:Math.max(0,eta-elapsed),
    confidence:null,prediction_range:{minimum:Math.max(1,eta-range),maximum:eta+range},
    method:models?.eta?'trained':'baseline',model_evaluated:Boolean(models?.eta)},
    prep:{minutes:prep,method:models?.prep?'trained':'baseline'},
    delay:{probability,risk,method:models?.delay?'trained':'heuristic',factors:features},
    features,delayThreshold:models?.delay?.metrics.threshold_minutes??45,version:artifact()?.version||'baseline-v1'};
}
export async function recordPredictions(pool:Pool,id:string) {
  const p=await orderPrediction(pool,id);if(!p)return;
  const rows:[string,number][]=[['eta',p.eta.predicted_eta_minutes],['prep',p.prep.minutes]];
  if(p.delay.probability!=null)rows.push(['delay',p.delay.probability]);
  for(const [kind,value] of rows)await pool.query(`INSERT INTO prediction_snapshots(order_id,kind,predicted_value,model_version,features)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(order_id,kind) DO NOTHING`,[id,kind,value,p.version,JSON.stringify({...p.features,delay_threshold_minutes:p.delayThreshold})]);
}
export async function evaluation(pool:Pool) {
  const r=await pool.query(`WITH times AS (
    SELECT order_id,min(occurred_at) FILTER(WHERE status='PLACED') placed,
      min(occurred_at) FILTER(WHERE status='ACCEPTED') accepted,min(occurred_at) FILTER(WHERE status='READY') ready,
      min(occurred_at) FILTER(WHERE status='DELIVERED') delivered FROM order_events GROUP BY order_id
  ), observations AS (
    SELECT p.kind,p.model_version,p.predicted_value,
      CASE p.kind WHEN 'eta' THEN extract(epoch FROM (t.delivered-t.placed))/60
        WHEN 'prep' THEN extract(epoch FROM (t.ready-t.accepted))/60
        WHEN 'delay' THEN CASE WHEN t.delivered IS NOT NULL THEN
          CASE WHEN extract(epoch FROM (t.delivered-t.placed))/60>coalesce((p.features->>'delay_threshold_minutes')::float8,45) THEN 1 ELSE 0 END END END AS actual
    FROM prediction_snapshots p JOIN times t ON t.order_id=p.order_id
  ) SELECT kind,model_version,count(*)::int AS samples,avg(abs(predicted_value-actual)) AS mae,
    sqrt(avg(power(predicted_value-actual,2))) AS rmse FROM observations WHERE actual IS NOT NULL
    GROUP BY kind,model_version ORDER BY kind,model_version`);
  return r.rows;
}
