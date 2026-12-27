import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { configuredProvider } from './ai-provider.js';
import { foodFilters, interpretFoodQuery, orderEvidence, searchFood } from './ai-data.js';
import { orchestrate } from './ai-orchestrator.js';
import { artifact, evaluation, orderPrediction } from './prediction-service.js';
import { demandForecast, operationsInsights } from './forecast.js';

const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req,res).catch(next)};
const actor=(req:Request)=>(req as any).user as {id:string;role:string};
export function aiRouter(pool:Pool) {
  const router=Router();
  router.get('/admin/readiness',wrap(async(req,res)=>{
    if(actor(req).role!=='ADMIN')return res.status(403).json({error:'Administrator account required'});
    const q=await pool.query(`SELECT
      (SELECT count(*)::int FROM orders WHERE status='DELIVERED') AS delivered,
      (SELECT count(*)::int FROM prediction_snapshots) AS snapshots,
      (SELECT count(DISTINCT order_id)::int FROM order_events WHERE status='READY') AS ready,
      (SELECT count(*)::int FROM restaurants WHERE owner_id IS NOT NULL) AS owned_kitchens`);
    const models=artifact()?.models;
    return res.json({providerConfigured:Boolean(configuredProvider()),
      neonConfigured:Boolean(process.env.NEON_AI_GATEWAY_BASE_URL&&process.env.NEON_AI_GATEWAY_TOKEN),
      neonEnabled:process.env.NEON_AI_ENABLED==='true',...q.rows[0],
      trained:{eta:Boolean(models?.eta),prep:Boolean(models?.prep),delay:Boolean(models?.delay),
        demand:Boolean(models?.demand&&Object.keys(models.demand).length)}});
  }));
  router.get('/config',(_req,res)=>res.json({available:Boolean(configuredProvider())}));
  router.get('/orders/:id/eta',wrap(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    if(!id.success)return res.status(400).json({error:'Invalid order'});
    if(!await orderEvidence(pool,id.data,actor(req)))return res.status(404).json({error:'Order not found'});
    return res.json((await orderPrediction(pool,id.data))?.eta);
  }));
  router.get('/orders/:id/delay-risk',wrap(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    if(!id.success)return res.status(400).json({error:'Invalid order'});
    if(!await orderEvidence(pool,id.data,actor(req)))return res.status(404).json({error:'Order not found'});
    return res.json((await orderPrediction(pool,id.data))?.delay);
  }));
  router.get('/restaurants/:id/insights',wrap(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    if(!id.success)return res.status(400).json({error:'Invalid restaurant'});
    const owner=await pool.query('SELECT id FROM restaurants WHERE id=$1 AND (owner_id=$2 OR $3=\'ADMIN\')',[id.data,actor(req).id,actor(req).role]);
    if(!owner.rowCount)return res.status(404).json({error:'Restaurant not found'});
    return res.json({demand:await demandForecast(pool,id.data)});
  }));
  for(const [path,fn] of [
    ['/admin/demand-forecast',()=>demandForecast(pool)],
    ['/admin/operations-insights',()=>operationsInsights(pool)],
    ['/admin/delay-analysis',async()=>({delays:(await operationsInsights(pool)).delays})],
    ['/admin/evaluation',async()=>({observed:await evaluation(pool),artifact:artifact()?.models||null})]
  ] as const)router.get(path,wrap(async(req,res)=>{
    if(actor(req).role!=='ADMIN')return res.status(403).json({error:'Administrator account required'});
    return res.json(await fn());
  }));
  router.post('/recommendations',wrap(async(req,res)=>{
    if(actor(req).role!=='CUSTOMER')return res.status(403).json({error:'Customer account required'});
    const p=foodFilters.safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Invalid food preferences'});
    return res.json({mode:'catalog-ranking',items:await searchFood(pool,p.data,actor(req).id)});
  }));
  router.post('/feedback',wrap(async(req,res)=>{
    const p=z.object({menuItemId:z.string().uuid(),kind:z.enum(['VIEW','ADD','LIKE'])}).safeParse(req.body);
    if(actor(req).role!=='CUSTOMER'||!p.success)return res.status(400).json({error:'Invalid feedback'});
    const r=await pool.query(`INSERT INTO food_interactions(user_id,menu_item_id,kind)
      SELECT $1,id,$3 FROM menu_items WHERE id=$2 RETURNING id`,[actor(req).id,p.data.menuItemId,p.data.kind]);
    return r.rowCount?res.status(201).json({recorded:true}):res.status(404).json({error:'Dish not found'});
  }));
  router.post('/assistant',wrap(async(req,res)=>{
    const p=z.object({question:z.string().trim().min(1).max(1000),orderId:z.string().uuid().optional()}).safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Invalid question'});
    try{return res.json(await orchestrate(pool,actor(req),p.data.question,p.data.orderId));}
    catch(error) {return res.status(503).json({error:error instanceof Error&&error.message==='AI_NOT_CONFIGURED'?'AI provider is not configured':'AI provider could not complete the request'});}
  }));
  return router;
}
export function supportHandler(pool:Pool) {
  return wrap(async(req,res)=>{
    const p=z.object({question:z.string().trim().min(1).max(1000),orderId:z.string().uuid().optional()}).safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Invalid question'});
    let id=p.data.orderId;
    if(!id&&actor(req).role==='CUSTOMER') {
      const latest=await pool.query('SELECT id FROM orders WHERE customer_id=$1 ORDER BY created_at DESC LIMIT 1',[actor(req).id]);
      id=latest.rows[0]?.id;
    }
    if(!id)return res.status(400).json({error:'Select an order first'});
    const evidence=await orderEvidence(pool,id,actor(req));
    if(!evidence)return res.status(404).json({error:'Order not found'});
    if(configuredProvider()) {
      try{return res.json(await orchestrate(pool,actor(req),p.data.question,id));}
      catch{/* The recorded order facts remain available when the provider is down. */}
    }
    return res.json({mode:'recorded-data',answer:'Your order from '+evidence.restaurant+' is '+evidence.status.toLowerCase().replaceAll('_',' ')+
      '. Payment status is '+(evidence.payment_status||'unconfirmed').toLowerCase()+'.'+
      (evidence.location_fresh?' A recent rider location is available in tracking.':' No recent rider location is available.')});
  });
}
export { interpretFoodQuery };
