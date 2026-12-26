import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { kickVercelDispatch } from './vercel-dispatch.js';
import { createHmac, timingSafeEqual } from 'node:crypto';

const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req,res).catch(next)};
const uuid=z.string().uuid();
export const paymentLinksConfigured=()=>Boolean(process.env.RAZORPAY_KEY_ID&&process.env.RAZORPAY_KEY_SECRET);

export function razorpayWebhook(pool:Pool){
  return wrap(async(req,res)=>{
    const secret=process.env.RAZORPAY_WEBHOOK_SECRET,raw=(req as any).rawBody;
    const signature=String(req.headers['x-razorpay-signature']||'');
    if(!secret)return res.status(503).json({error:'Webhook is not configured'});
    if(!Buffer.isBuffer(raw)||!/^[a-f0-9]{64}$/i.test(signature))return res.status(401).json({error:'Invalid signature'});
    const expected=createHmac('sha256',secret).update(raw).digest(),supplied=Buffer.from(signature,'hex');
    if(!timingSafeEqual(expected,supplied))return res.status(401).json({error:'Invalid signature'});
    if(req.body?.event!=='payment_link.paid')return res.json({received:true});
    const link=req.body?.payload?.payment_link?.entity;
    if(!link||!uuid.safeParse(link.reference_id).success||typeof link.id!=='string')return res.status(400).json({error:'Invalid payment link event'});
    const found=await pool.query('SELECT 1 FROM payment_links WHERE order_id=$1 AND provider_link_id=$2',[link.reference_id,link.id]);
    if(!found.rowCount)return res.status(503).json({error:'Payment link is not recorded yet'});
    // Fetch the provider's current record before marking the order paid. Repeated events are safe.
    await reconcilePayment(pool,link.reference_id);
    const state=await pool.query('SELECT status FROM payment_links WHERE order_id=$1',[link.reference_id]);
    if(state.rows[0]?.status!=='PAID')return res.status(503).json({error:'Payment confirmation is pending'});
    kickVercelDispatch(pool);
    return res.json({received:true});
  });
}
async function provider(path:string,body?:unknown) {
  if(!paymentLinksConfigured())throw new Error('PAYMENT_PROVIDER_UNAVAILABLE');
  const base=(process.env.RAZORPAY_API_BASE||'https://api.razorpay.com/v1').replace(/\/$/,'');
  const credentials=Buffer.from(process.env.RAZORPAY_KEY_ID+':'+process.env.RAZORPAY_KEY_SECRET).toString('base64');
  const response=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Basic '+credentials,'Content-Type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('PAYMENT_PROVIDER_UNAVAILABLE');
  return await response.json() as any;
}

export async function requestRefund(pool:Pool,orderId:string) {
  const client=await pool.connect();
  let paymentId='';
  try {
    await client.query('BEGIN');
    const r=await client.query(`SELECT rr.amount_cents,rr.status,l.provider_link_id FROM refund_requests rr
      JOIN payment_links l ON l.order_id=rr.order_id WHERE rr.order_id=$1 FOR UPDATE OF rr`,[orderId]);
    const row=r.rows[0];
    if(!row||row.status!=='PENDING_REVIEW')throw new Error('Refund is unavailable for processing');
    const link=await provider('/payment_links/'+encodeURIComponent(row.provider_link_id));
    const payment=Array.isArray(link.payments)?link.payments.find((p:any)=>p.status==='captured'&&Number(p.amount)===Number(row.amount_cents)):null;
    if(link.reference_id!==orderId||!payment?.payment_id)throw new Error('Captured payment could not be verified');
    paymentId=String(payment.payment_id);
    await client.query("UPDATE refund_requests SET status='PROCESSING',provider_payment_id=$2 WHERE order_id=$1",[orderId,paymentId]);
    await client.query('COMMIT');
    // A timeout can mean the provider accepted the request. Leave it processing for reconciliation.
    const refund=await provider('/payments/'+encodeURIComponent(paymentId)+'/refund',{amount:Number(row.amount_cents),receipt:orderId});
    await pool.query('UPDATE refund_requests SET provider_refund_id=$2,status=$3 WHERE order_id=$1',
      [orderId,refund.id,refund.status==='processed'?'REFUNDED':'PROCESSING']);
    return {status:refund.status==='processed'?'REFUNDED':'PROCESSING'};
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
export async function reconcilePayment(pool:Pool,orderId:string) {
  const r=await pool.query(`SELECT l.provider_link_id,l.status,o.total_cents FROM payment_links l JOIN orders o ON o.id=l.order_id WHERE l.order_id=$1`,[orderId]);
  if(!r.rowCount)return;
  const link=r.rows[0];
  if(link.status!=='PENDING')return;
  const payment=await provider('/payment_links/'+encodeURIComponent(link.provider_link_id));
  if(payment.id!==link.provider_link_id||payment.reference_id!==orderId||payment.currency!=='INR'||Number(payment.amount)!==Number(link.total_cents))return;
  const paid=payment.status==='paid'&&Number(payment.amount_paid)===Number(link.total_cents);
  const state=paid?'PAID':payment.status==='expired'?'EXPIRED':payment.status==='cancelled'?'CANCELLED':null;
  if(!state)return;
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE',[orderId]);
    await client.query('UPDATE payment_links SET status=$2,updated_at=now() WHERE order_id=$1',[orderId,state]);
    if(paid)await client.query(`INSERT INTO payments(order_id,provider_ref,status) VALUES($1,$2,'SUCCEEDED')
      ON CONFLICT(order_id) DO UPDATE SET status='SUCCEEDED'`,[orderId,'razorpay-link-'+link.provider_link_id]);
    if(paid)await client.query(`INSERT INTO refund_requests(order_id,amount_cents)
      SELECT id,total_cents FROM orders WHERE id=$1 AND status='CANCELLED' AND total_cents>0
      ON CONFLICT(order_id) DO NOTHING`,[orderId]);
    await client.query('COMMIT');
  } catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}

export async function checkRefund(pool:Pool,orderId:string,refundId:string){
  if(!/^rfnd_[a-zA-Z0-9]+$/.test(refundId))throw new Error('Invalid refund ID');
  const r=await pool.query('SELECT * FROM refund_requests WHERE order_id=$1',[orderId]),row=r.rows[0];
  if(!row||!row.provider_payment_id||row.status!=='PROCESSING')throw new Error('Refund is not processing');
  const refund=await provider('/payments/'+encodeURIComponent(row.provider_payment_id)+'/refunds/'+encodeURIComponent(refundId));
  if(refund.payment_id!==row.provider_payment_id||Number(refund.amount)!==Number(row.amount_cents))throw new Error('Refund does not match');
  const status=refund.status==='processed'?'REFUNDED':refund.status==='failed'?'PENDING_REVIEW':'PROCESSING';
  await pool.query('UPDATE refund_requests SET provider_refund_id=$2,status=$3 WHERE order_id=$1',[orderId,refundId,status]);
  return {status};
}
export function paymentRouter(pool:Pool) {
  const router=Router();
  async function owned(req:Request) {
    if(!uuid.safeParse(req.params.id).success)return null;
    const r=await pool.query(`SELECT o.id,o.total_cents,o.status,p.status AS payment_status FROM orders o
      LEFT JOIN payments p ON p.order_id=o.id WHERE o.id=$1 AND o.customer_id=$2`,[req.params.id,(req as any).user.id]);
    return r.rows[0]||null;
  }
  router.post('/orders/:id/link',wrap(async(req,res)=>{
    const order=await owned(req);
    if(!order)return res.status(404).json({error:'Order not found'});
    if(order.payment_status==='SUCCEEDED')return res.json({status:'PAID'});
    if(order.status!=='PLACED')return res.status(409).json({error:'Order is no longer payable'});
    if(!paymentLinksConfigured())return res.status(503).json({error:'Payment provider is not configured'});
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      const locked=await client.query('SELECT status FROM orders WHERE id=$1 FOR UPDATE',[order.id]);
      if(locked.rows[0]?.status!=='PLACED'){await client.query('ROLLBACK');return res.status(409).json({error:'Order is no longer payable'});}
      const paid=await client.query("SELECT 1 FROM payments WHERE order_id=$1 AND status='SUCCEEDED'",[order.id]);
      if(paid.rowCount){await client.query('COMMIT');return res.json({status:'PAID'});}
      const existing=await client.query('SELECT payment_url,status FROM payment_links WHERE order_id=$1',[order.id]);
      if(existing.rowCount&&existing.rows[0].status==='PENDING'){await client.query('COMMIT');return res.json(existing.rows[0]);}
      if(existing.rowCount)await client.query('DELETE FROM payment_links WHERE order_id=$1',[order.id]);
      const link=await provider('/payment_links',{amount:Number(order.total_cents),currency:'INR',reference_id:order.id,
        description:'Tomato Live order '+order.id,accept_partial:false,notify:{sms:false,email:false},reminder_enable:false});
      if(!link.id||!link.short_url||!String(link.short_url).startsWith('https://'))throw new Error('PAYMENT_PROVIDER_UNAVAILABLE');
      await client.query('INSERT INTO payment_links(order_id,provider_link_id,payment_url) VALUES($1,$2,$3)',[order.id,link.id,link.short_url]);
      await client.query('COMMIT');
      kickVercelDispatch(pool);
      return res.status(201).json({status:'PENDING',payment_url:link.short_url});
    }catch(e){await client.query('ROLLBACK');return res.status(503).json({error:'Payment link could not be created'});}
    finally{client.release();}
  }));
  router.post('/orders/:id/confirm',wrap(async(req,res)=>{
    const order=await owned(req);
    if(!order)return res.status(404).json({error:'Order not found'});
    if(order.payment_status==='SUCCEEDED')return res.json({status:'PAID'});
    try{await reconcilePayment(pool,order.id);}catch{return res.status(503).json({error:'Payment status is temporarily unavailable'});}
    const r=await pool.query('SELECT status,payment_url FROM payment_links WHERE order_id=$1',[order.id]);
    return res.json(r.rows[0]||{status:'NOT_STARTED'});
  }));
  return router;
}
