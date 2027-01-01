import { Redis } from 'ioredis';
import { redisConnection } from './dispatch-queue.js';
import { paymentLinksConfigured } from './payment-links.js';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { requestRefund, checkRefund } from './payment-links.js';
import { launchPlanRouter } from './launch-plan.js';

const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req,res).catch(next)};
const id=z.string().uuid();
export function adminRouter(pool:Pool) {
  const router=Router();
  router.use('/launch-plan',launchPlanRouter(pool));
  router.get('/launch-readiness',wrap(async(_req,res)=>{
    const counts=await pool.query(`SELECT
      (SELECT count(*)::int FROM partner_approvals WHERE status='APPROVED') AS approved_partners,
      (SELECT count(*)::int FROM restaurants r JOIN partner_approvals a ON a.user_id=r.owner_id
        WHERE r.is_open AND a.status='APPROVED') AS open_kitchens,
      (SELECT count(*)::int FROM riders r JOIN partner_approvals a ON a.user_id=r.user_id
        WHERE a.status='APPROVED') AS approved_riders,
      (SELECT count(*)::int FROM orders WHERE status='DELIVERED') AS delivered`);
    const redis=new Redis({...redisConnection(),lazyConnect:true,enableOfflineQueue:false});
    let redisAvailable=false,workerHeartbeat=false;
    try{
      await redis.connect();redisAvailable=(await redis.ping())==='PONG';
      workerHeartbeat=Boolean(await redis.get('tomato:dispatch:heartbeat'));
    }catch{}finally{redis.disconnect();}
    return res.json({database:true,redisAvailable,workerHeartbeat,...counts.rows[0],
      paymentKeysConfigured:paymentLinksConfigured(),webhookConfigured:Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
      emailConfigured:Boolean(process.env.RESEND_API_KEY&&process.env.AUTH_EMAIL_FROM),
      emailVerificationRequired:process.env.AUTH_REQUIRE_EMAIL_VERIFICATION==='true',
      testEmailSender:/@resend\.dev[>\s]*$/i.test(process.env.AUTH_EMAIL_FROM||'')});
  }));
  router.get('/partners',wrap(async(_req,res)=>{
    const q=await pool.query(`SELECT u.id,u.email,u.role,u.created_at,coalesce(a.status,'PENDING') AS status,a.reason
      FROM users u LEFT JOIN partner_approvals a ON a.user_id=u.id
      WHERE u.role IN ('RESTAURANT','RIDER') ORDER BY u.created_at DESC LIMIT 500`);
    return res.json(q.rows);
  }));
  router.patch('/partners/:id',wrap(async(req,res)=>{
    const p=z.object({status:z.enum(['APPROVED','REJECTED','PENDING']),reason:z.string().trim().min(3).max(500),
      checks:z.object({identity:z.boolean(),eligibility:z.boolean(),contact:z.boolean()}).optional()}).safeParse(req.body);
    if(!id.safeParse(req.params.id).success||!p.success)return res.status(400).json({error:'Invalid approval'});
    if(p.data.status==='APPROVED'&&(!p.data.checks?.identity||!p.data.checks.eligibility||!p.data.checks.contact))
      return res.status(400).json({error:'Complete the partner verification checklist first'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const q=await client.query(`INSERT INTO partner_approvals(user_id,status,reviewed_by,reviewed_at,reason)
        SELECT id,$2,$3,now(),$4 FROM users WHERE id=$1 AND role IN ('RESTAURANT','RIDER')
        ON CONFLICT(user_id) DO UPDATE SET status=EXCLUDED.status,reviewed_by=EXCLUDED.reviewed_by,
        reviewed_at=now(),reason=EXCLUDED.reason RETURNING user_id,status`,
        [req.params.id,p.data.status,(req as any).user.id,p.data.reason]);
      if(!q.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Partner not found'});}
      await client.query('INSERT INTO audit_events(actor_id,action,subject_id,details) VALUES($1,$2,$3,$4)',
        [(req as any).user.id,'PARTNER_REVIEW',req.params.id,JSON.stringify(p.data)]);
      await client.query('COMMIT');return res.json(q.rows[0]);
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }));
  router.get('/audit',wrap(async(_req,res)=>{
    const q=await pool.query('SELECT action,subject_id,details,created_at FROM audit_events ORDER BY id DESC LIMIT 100');
    return res.json(q.rows);
  }));
  router.get('/coupons',wrap(async(_req,res)=>{
    const q=await pool.query('SELECT * FROM checkout_coupons ORDER BY code');return res.json(q.rows);
  }));
  router.put('/coupons/:code',wrap(async(req,res)=>{
    const code=String(req.params.code).toUpperCase();
    const p=z.object({percent:z.number().min(1).max(100),minimum:z.number().min(0).max(100000),
      active:z.boolean(),expiresAt:z.string().datetime().nullable()}).safeParse(req.body);
    if(!/^[A-Z0-9_-]{3,40}$/.test(code)||!p.success)return res.status(400).json({error:'Invalid coupon'});
    const v=p.data;
    const q=await pool.query(`INSERT INTO checkout_coupons(code,discount_bps,minimum_cents,active,expires_at)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(code) DO UPDATE SET discount_bps=EXCLUDED.discount_bps,
      minimum_cents=EXCLUDED.minimum_cents,active=EXCLUDED.active,expires_at=EXCLUDED.expires_at RETURNING *`,
      [code,Math.round(v.percent*100),Math.round(v.minimum*100),v.active,v.expiresAt]);
    return res.json(q.rows[0]);
  }));
  router.get('/support',wrap(async(_req,res)=>{
    const q=await pool.query('SELECT id,order_id,message,status,reply,created_at FROM support_tickets ORDER BY created_at DESC LIMIT 100');
    return res.json(q.rows);
  }));
  router.patch('/support/:id',wrap(async(req,res)=>{
    const p=z.object({reply:z.string().trim().min(1).max(2000),status:z.enum(['OPEN','RESOLVED'])}).safeParse(req.body);
    if(!id.safeParse(req.params.id).success||!p.success)return res.status(400).json({error:'Invalid support reply'});
    const q=await pool.query('UPDATE support_tickets SET reply=$2,status=$3 WHERE id=$1 RETURNING id',
      [req.params.id,p.data.reply,p.data.status]);
    return q.rowCount?res.json(q.rows[0]):res.status(404).json({error:'Ticket not found'});
  }));
  router.get('/refunds',wrap(async(_req,res)=>{
    const r=await pool.query('SELECT * FROM refund_requests ORDER BY created_at DESC LIMIT 100');return res.json(r.rows);
  }));
  router.post('/refunds/:id/process',wrap(async(req,res)=>{
    if(!id.safeParse(req.params.id).success)return res.status(400).json({error:'Invalid order'});
    try{return res.json(await requestRefund(pool,String(req.params.id)));}catch{return res.status(409).json({error:'Refund could not be confirmed. Check its status in Razorpay before retrying.'});}
  }));
  router.post('/refunds/:id/check',wrap(async(req,res)=>{
    const p=z.object({refundId:z.string().max(100)}).safeParse(req.body);
    if(!id.safeParse(req.params.id).success||!p.success)return res.status(400).json({error:'Invalid refund details'});
    try{return res.json(await checkRefund(pool,String(req.params.id),p.data.refundId));}catch{return res.status(409).json({error:'Refund could not be verified'});}
  }));
  router.get('/overview',wrap(async(_req,res)=>{
    const [summary,orders,riders,restaurants,customers]=await Promise.all([
      pool.query(`SELECT (SELECT count(*)::int FROM orders) AS total_orders,
        (SELECT count(*)::int FROM orders WHERE status NOT IN ('DELIVERED','CANCELLED')) AS active_orders,
        (SELECT count(*)::int FROM orders WHERE status='DELIVERED') AS completed_orders,
        (SELECT count(*)::int FROM orders WHERE status='CANCELLED') AS cancelled_orders,
        (SELECT coalesce(sum(total_cents),0) FROM orders WHERE status='DELIVERED') AS revenue_cents,
        (SELECT count(*)::int FROM riders WHERE is_online AND last_seen_at>now()-interval '60 seconds') AS online_riders,
        (SELECT count(*)::int FROM riders WHERE NOT is_online OR last_seen_at IS NULL OR last_seen_at<=now()-interval '60 seconds') AS offline_riders,
        (SELECT count(*)::int FROM restaurants WHERE is_open) AS open_restaurants,
        (SELECT avg(extract(epoch FROM (d.occurred_at-p.occurred_at))/60) FROM order_events p JOIN order_events d ON d.order_id=p.order_id
          WHERE p.status='PLACED' AND d.status='DELIVERED') AS average_minutes,
        (SELECT count(*)::int FROM delivery_offers WHERE status='ACCEPTED') AS accepted_offers,
        (SELECT count(*)::int FROM delivery_offers WHERE status IN ('ACCEPTED','REJECTED','EXPIRED')) AS closed_offers`),
      pool.query(`SELECT o.id,o.status,o.total_cents,o.created_at,r.name AS restaurant FROM orders o
        JOIN restaurants r ON r.id=o.restaurant_id ORDER BY o.created_at DESC LIMIT 100`),
      pool.query(`SELECT r.id,u.email,r.capacity,r.is_online AND r.last_seen_at>now()-interval '60 seconds' AS online,
        CASE WHEN r.is_online AND r.last_seen_at>now()-interval '60 seconds' THEN r.latitude END AS latitude,
        CASE WHEN r.is_online AND r.last_seen_at>now()-interval '60 seconds' THEN r.longitude END AS longitude,
        r.last_seen_at,(SELECT count(*)::int FROM assignments a WHERE a.rider_id=r.id AND a.state='ACCEPTED') AS active
        FROM riders r JOIN users u ON u.id=r.user_id ORDER BY u.email LIMIT 200`),
      pool.query('SELECT id,name,is_open,latitude,longitude FROM restaurants ORDER BY name LIMIT 200'),
      pool.query(`SELECT u.id,u.email,count(o.id)::int AS orders FROM users u LEFT JOIN orders o ON o.customer_id=u.id
        WHERE u.role='CUSTOMER' GROUP BY u.id ORDER BY u.email LIMIT 200`)
    ]);
    res.json({summary:summary.rows[0],orders:orders.rows,riders:riders.rows,restaurants:restaurants.rows,customers:customers.rows});
  }));
  router.patch('/restaurants/:id',wrap(async(req,res)=>{
    const p=z.object({open:z.boolean()}).safeParse(req.body);
    if(!id.safeParse(req.params.id).success||!p.success)return res.status(400).json({error:'Invalid restaurant update'});
    const r=await pool.query('UPDATE restaurants SET is_open=$2 WHERE id=$1 RETURNING id,is_open',[req.params.id,p.data.open]);
    return r.rowCount?res.json(r.rows[0]):res.status(404).json({error:'Restaurant not found'});
  }));
  router.patch('/riders/:id',wrap(async(req,res)=>{
    const p=z.object({capacity:z.number().int().min(1).max(5)}).safeParse(req.body);
    if(!id.safeParse(req.params.id).success||!p.success)return res.status(400).json({error:'Invalid rider update'});
    const r=await pool.query('UPDATE riders SET capacity=$2 WHERE id=$1 RETURNING id,capacity',[req.params.id,p.data.capacity]);
    return r.rowCount?res.json(r.rows[0]):res.status(404).json({error:'Rider not found'});
  }));
  router.post('/earnings',wrap(async(req,res)=>{
    const p=z.object({orderId:id,amountCents:z.number().int().positive().max(10000000)}).safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Invalid earnings record'});
    const r=await pool.query(`INSERT INTO rider_earnings(order_id,amount_cents)
      SELECT order_id,$2 FROM assignments WHERE order_id=$1 AND state='COMPLETED'
      ON CONFLICT DO NOTHING RETURNING order_id`,[p.data.orderId,p.data.amountCents]);
    return r.rowCount?res.status(201).json(r.rows[0]):res.status(409).json({error:'Delivery incomplete or earnings already recorded'});
  }));
  router.get('/customers/:id/orders',wrap(async(req,res)=>{
    if(!id.safeParse(req.params.id).success)return res.status(400).json({error:'Invalid customer'});
    const r=await pool.query('SELECT id,status,total_cents,created_at FROM orders WHERE customer_id=$1 ORDER BY created_at DESC LIMIT 50',[req.params.id]);
    res.json({orders:r.rows});
  }));
  return router;
}
