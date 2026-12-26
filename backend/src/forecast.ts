import type { Pool } from 'pg';
import { artifact, localFeatures, modelValue } from './prediction-service.js';

const hour=3600000,offset=19800000;
const hourStart=(time:number)=>Math.floor((time+offset)/hour)*hour-offset;
export async function demandForecast(pool:Pool,restaurantId?:string) {
  const result=await pool.query(`SELECT date_trunc('hour',created_at AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AS bucket,
    count(*)::int AS count FROM orders WHERE created_at>=now()-interval '8 weeks'
    AND ($1::uuid IS NULL OR restaurant_id=$1) GROUP BY bucket ORDER BY bucket`,[restaurantId||null]);
  if(!result.rowCount)return {method:'insufficient-data',observed:[],forecast:[]};
  const values=new Map<number,number>(result.rows.map(r=>[new Date(r.bucket).getTime(),Number(r.count)]));
  const now=hourStart(Date.now()),start=Math.min(...values.keys()),observed=[];
  for(let t=start;t<now;t+=hour){const count=values.get(t)||0;values.set(t,count);observed.push({at:new Date(t).toISOString(),orders:count});}
  if(!observed.length)return {method:'insufficient-data',observed,forecast:[]};
  const model=artifact()?.models.demand?.[restaurantId||'city'];
  const forecast=[];
  for(let i=1;i<=24;i++) {
    const t=now+i*hour,lag24=values.get(t-24*hour),lag168=values.get(t-168*hour);
    const matching=observed.filter(o=>localFeatures(new Date(o.at)).hour===localFeatures(new Date(t)).hour);
    const baseline=matching.length?matching.reduce((s,o)=>s+o.orders,0)/matching.length:
      observed.reduce((s,o)=>s+o.orders,0)/observed.length;
    const predicted=model&&lag24!=null&&lag168!=null?
      modelValue(model,{...localFeatures(new Date(t)),lag_24:lag24,lag_168:lag168}):baseline;
    const count=Math.max(0,Math.round(predicted*10)/10);
    values.set(t,count);forecast.push({at:new Date(t).toISOString(),orders:count});
  }
  return {method:model?'trained-with-baseline-fallback':'historical-hourly-average',observed:observed.slice(-48),forecast};
}
export async function operationsInsights(pool:Pool) {
  const [zones,delays]=await Promise.all([
    pool.query(`SELECT round(r.latitude::numeric,2)::float8 AS latitude,round(r.longitude::numeric,2)::float8 AS longitude,
      count(o.id)::int AS orders FROM orders o JOIN restaurants r ON r.id=o.restaurant_id
      WHERE o.created_at>now()-interval '24 hours' AND r.latitude IS NOT NULL AND r.longitude IS NOT NULL
      GROUP BY 1,2 ORDER BY orders DESC LIMIT 100`),
    pool.query(`WITH times AS (SELECT order_id,min(occurred_at) FILTER(WHERE status='ACCEPTED') accepted,
      min(occurred_at) FILTER(WHERE status='READY') ready,min(occurred_at) FILTER(WHERE status='ASSIGNED') assigned,
      min(occurred_at) FILTER(WHERE status='DELIVERED') delivered,min(occurred_at) FILTER(WHERE status='PLACED') placed
      FROM order_events GROUP BY order_id)
      SELECT CASE WHEN extract(epoch FROM (ready-accepted))/60>30 THEN 'Long preparation'
        WHEN extract(epoch FROM (assigned-ready))/60>10 THEN 'Long rider wait'
        WHEN delivered IS NOT NULL AND extract(epoch FROM (delivered-placed))/60>45 THEN 'Long total duration'
        ELSE 'Within thresholds' END AS category,count(*)::int AS orders
      FROM times WHERE delivered IS NOT NULL AND placed>now()-interval '7 days' GROUP BY 1`)
  ]);
  return {zones:zones.rows,delays:delays.rows,window:'Observed orders in 24 hours; completed deliveries in 7 days',
    classifications:'Duration thresholds indicate possible contributors, not confirmed causes'};
}
