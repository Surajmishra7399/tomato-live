import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { checkoutInput, CheckoutError, quoteCheckout } from './checkout-service.js';

const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req,res).catch(next)};
const user=(req:Request)=>(req as any).user.id as string;
const addressInput=z.object({label:z.string().trim().min(1).max(40),address:z.string().trim().min(5).max(500),
  latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)});
export function checkoutRouter(pool:Pool,paymentsAvailable:boolean){
  const router=Router();
  router.get('/test-orders',wrap(async(req,res)=>{
    const r=await pool.query(`SELECT t.id,t.total_cents/100.0 AS total,t.delivery_address,t.created_at,
      (SELECT jsonb_agg(jsonb_build_object('name',coalesce(m.name,'Unavailable dish'),'quantity',i.quantity))
       FROM jsonb_to_recordset(t.items) AS i("menuItemId" uuid,quantity integer) LEFT JOIN menu_items m ON m.id=i."menuItemId") AS items
      FROM test_checkouts t WHERE customer_id=$1 ORDER BY created_at DESC LIMIT 50`,[user(req)]);
    return res.json(r.rows);
  }));
  router.post('/test-order',wrap(async(req,res)=>{
    const p=checkoutInput.safeParse(req.body);
    const key=String(req.headers['idempotency-key']||'');
    if(!p.success||!p.data.address||key.length<8||key.length>200)return res.status(400).json({error:'Delivery address and request key are required'});
    try{
      const q=await quoteCheckout(pool,p.data,true);
      const r=await pool.query(`INSERT INTO test_checkouts(customer_id,items,delivery_address,total_cents,idempotency_key) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(customer_id,idempotency_key) DO UPDATE SET idempotency_key=EXCLUDED.idempotency_key RETURNING id,total_cents,created_at`,
        [user(req),JSON.stringify(p.data.items),p.data.address,q.total,key]);
      return res.status(201).json({id:r.rows[0].id,total:r.rows[0].total_cents/100,testOrder:true});
    }catch(e){if(e instanceof CheckoutError)return res.status(409).json({error:e.message});throw e;}
  }));
  router.post('/quote',wrap(async(req,res)=>{
    const p=checkoutInput.safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Invalid checkout details'});
    try {const testMode=req.body.testMode===true;const q=await quoteCheckout(pool,p.data,testMode);return res.json({subtotal:q.subtotal/100,deliveryFee:q.fee/100,
      tax:q.tax/100,discount:q.discount/100,total:q.total/100,distanceKm:q.distanceKm,paymentsAvailable:testMode||paymentsAvailable,testMode});}
    catch(e){if(e instanceof CheckoutError)return res.status(409).json({error:e.message});throw e;}
  }));
  router.get('/addresses',wrap(async(req,res)=>{
    const r=await pool.query('SELECT id,label,address,latitude,longitude FROM customer_addresses WHERE user_id=$1 ORDER BY created_at DESC',[user(req)]);
    return res.json(r.rows);
  }));
  router.post('/addresses',wrap(async(req,res)=>{
    const p=addressInput.safeParse(req.body);if(!p.success)return res.status(400).json({error:'Invalid address'});
    const a=p.data,r=await pool.query('INSERT INTO customer_addresses(user_id,label,address,latitude,longitude) VALUES($1,$2,$3,$4,$5) RETURNING id,label,address,latitude,longitude',[user(req),a.label,a.address,a.latitude,a.longitude]);
    return res.status(201).json(r.rows[0]);
  }));
  router.put('/addresses/:id',wrap(async(req,res)=>{
    const p=addressInput.safeParse(req.body);
    if(!p.success||!z.string().uuid().safeParse(req.params.id).success)return res.status(400).json({error:'Invalid address'});
    const a=p.data,r=await pool.query(`UPDATE customer_addresses SET label=$3,address=$4,latitude=$5,longitude=$6
      WHERE id=$1 AND user_id=$2 RETURNING id,label,address,latitude,longitude`,[req.params.id,user(req),a.label,a.address,a.latitude,a.longitude]);
    return r.rowCount?res.json(r.rows[0]):res.status(404).json({error:'Address not found'});
  }));
  router.delete('/addresses/:id',wrap(async(req,res)=>{
    if(!z.string().uuid().safeParse(req.params.id).success)return res.status(400).json({error:'Invalid address'});
    const r=await pool.query('DELETE FROM customer_addresses WHERE id=$1 AND user_id=$2 RETURNING id',[req.params.id,user(req)]);
    return r.rowCount?res.json({deleted:true}):res.status(404).json({error:'Address not found'});
  }));
  return router;
}
