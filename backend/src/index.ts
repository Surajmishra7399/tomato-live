import { publicPolicyRouter } from './public-policies.js';
import { accountRouter, distributedAuthLimit, emailConfigured, sendAccountLink } from './account-security.js';
import { catalogRouter, engagementRouter } from './catalog-routes.js';
import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import { z } from 'zod';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import {createHmac,timingSafeEqual} from 'node:crypto';
import { riderRouter } from './rider-routes.js';
import { restaurantRouter } from './restaurant-routes.js';
import { adminRouter } from './admin-routes.js';
import { aiRouter, supportHandler } from './ai-routes.js';
import { interpretFoodQuery, searchFood } from './ai-data.js';
import { orderPrediction, recordPredictions } from './prediction-service.js';
import { trackingStream } from './tracking.js';
import { paymentRouter, paymentLinksConfigured, razorpayWebhook } from './payment-links.js';
import { transitionOrder } from './order-workflow.js';
import { checkoutRouter } from './checkout-routes.js';
import { checkoutInput, CheckoutError, quoteCheckout } from './checkout-service.js';

const app=express(); app.use(cors({origin:process.env.CORS_ORIGIN?.split(',')??true})); app.use(express.json({limit:'256kb',verify:(req:any,_res,buf)=>{req.rawBody=Buffer.from(buf)}}));
const pool=new Pool({connectionString:process.env.DATABASE_URL});
// Local simulation is disabled in production.
const localDemoPayments=process.env.NODE_ENV!=='production' && process.env.LOCAL_DEMO_PAYMENTS==='true' && !paymentLinksConfigured();
const authLimit=rateLimit({windowMs:60_000,limit:20});
const secret=process.env.JWT_SECRET;
if(process.env.NODE_ENV==='production'&&(!secret||secret.length<32))throw new Error('JWT_SECRET must be set to at least 32 characters in production');
const jwtSecret=secret||'local-development-only-change-this-secret';
type TokenUser={id:string;role:string};
function auth(req:express.Request,res:express.Response,next:express.NextFunction){
  const value=req.headers.authorization?.replace(/^Bearer /,'');
  let claims:any;
  try{claims=jwt.verify(value||'',jwtSecret);}catch{return res.status(401).json({error:'Authentication required'});}
  if(!claims?.id)return res.status(401).json({error:'Authentication required'});
  void pool.query('SELECT id,email,role,token_version FROM users WHERE id=$1',[claims.id]).then(q=>{
    const u=q.rows[0];
    if(!u||Number(claims.version||0)!==u.token_version)return res.status(401).json({error:'Authentication required'});
    (req as any).user={id:u.id,email:u.email,role:u.role,version:u.token_version};next();
  }).catch(next);
}
const approvedPartner:express.RequestHandler=(req,res,next)=>{
  const user=(req as any).user as TokenUser;
  void pool.query("SELECT 1 FROM partner_approvals WHERE user_id=$1 AND status='APPROVED'",[user.id])
    .then(r=>r.rowCount?next():res.status(403).json({error:'Partner approval required. Contact platform operations.'})).catch(next);
};
function role(...allowed:string[]){return(req:express.Request,res:express.Response,next:express.NextFunction)=>allowed.includes((req as any).user?.role)?next():res.status(403).json({error:'Forbidden'})}
const handleAsync = (handler: (req: express.Request, res: express.Response, next: express.NextFunction) => Promise<unknown>): express.RequestHandler => (req, res, next) => { void handler(req, res, next).catch(next); };
app.post('/api/razorpay-webhook',razorpayWebhook(pool));
app.get('/health',handleAsync(async(_,res)=>{try{await pool.query('SELECT 1');res.json({status:'ok',database:'connected'})}catch{res.status(503).json({status:'degraded',database:'unavailable'})}}));
app.get('/api/checkout/options',(_req,res)=>res.json({localDemoPayments,paymentProvider:paymentLinksConfigured()}));
app.get('/api/partners/status',auth,role('RESTAURANT','RIDER'),handleAsync(async(req,res)=>{
  const q=await pool.query('SELECT status,reason FROM partner_approvals WHERE user_id=$1',[(req as any).user.id]);
  return res.json(q.rows[0]||{status:'PENDING',reason:''});
}));
app.use('/api/public',publicPolicyRouter());
app.use('/api/catalog',catalogRouter(pool));
app.use('/api/engagement',auth,role('CUSTOMER'),engagementRouter(pool));
app.use('/api/checkout',auth,role('CUSTOMER'),checkoutRouter(pool,localDemoPayments||paymentLinksConfigured()));
app.use('/api/account',accountRouter(pool));
app.post('/api/auth/register',distributedAuthLimit,authLimit,handleAsync(async(req,res)=>{const p=z.object({email:z.string().email(),password:z.string().min(10).max(72).refine(v=>Buffer.byteLength(v,'utf8')<=72),role:z.enum(['CUSTOMER','RESTAURANT','RIDER']).default('CUSTOMER')}).safeParse(req.body);if(!p.success)return res.status(400).json({error:'Invalid registration data'});try{const hash=await bcrypt.hash(p.data.password,12);const r=await pool.query('INSERT INTO users(email,password_hash,role) VALUES($1,$2,$3) RETURNING id,email,role',[p.data.email.toLowerCase(),hash,p.data.role]);if(p.data.role==='RIDER')await pool.query('INSERT INTO riders(user_id,capacity) VALUES($1,1)',[r.rows[0].id]);if(emailConfigured())await sendAccountLink(pool,r.rows[0].id,r.rows[0].email,'VERIFY').catch(()=>console.error('Verification email delivery failed'));
res.status(201).json({...r.rows[0],verificationRequired:process.env.AUTH_REQUIRE_EMAIL_VERIFICATION==='true'})}catch(e){const code=(e as {code?:string})?.code;if(code==='23505')return res.status(409).json({error:'Email already registered'});console.error('Account registration failed',e);return res.status(503).json({error:'Account service is unavailable. Check the database connection and try again.'})}}));
app.post('/api/auth/login',distributedAuthLimit,authLimit,handleAsync(async(req,res)=>{const p=z.object({email:z.string().email(),password:z.string()}).safeParse(req.body);if(!p.success)return res.status(400).json({error:'Invalid login'});const r=await pool.query('SELECT id,email,password_hash,role,email_verified_at,token_version FROM users WHERE email=$1',[p.data.email.toLowerCase()]);const u=r.rows[0];if(!u||!await bcrypt.compare(p.data.password,u.password_hash))return res.status(401).json({error:'Invalid credentials'});if(process.env.AUTH_REQUIRE_EMAIL_VERIFICATION==='true'&&!u.email_verified_at)return res.status(403).json({error:'Verify your email before signing in. Use resend verification.'});const user={id:u.id,email:u.email,role:u.role};res.json({token:jwt.sign({...user,version:u.token_version},jwtSecret,{expiresIn:'12h'}),user})}));
app.get('/api/menu',handleAsync(async(req,res)=>{const requested=Number(req.query.maxPrice);const max=Number.isFinite(requested)&&requested>0?Math.min(requested,21474836.47):21474836.47;const r=await pool.query(`SELECT m.id,m.restaurant_id,m.name,m.image_url,m.price_cents/100.0 AS price,m.category,m.vegetarian,m.spicy,r.name AS restaurant,(r.owner_id IS NOT NULL) AS orderable FROM menu_items m JOIN restaurants r ON r.id=m.restaurant_id
WHERE m.available=true AND r.is_open=true AND (r.id='8e50a3f0-2500-4000-8000-000000000001' OR
r.owner_id IN (SELECT user_id FROM partner_approvals WHERE status='APPROVED')) AND m.price_cents<=$1 ORDER BY r.name,m.name`,[Math.round(max*100)]);res.json(r.rows)}));
app.post('/api/ai/search',handleAsync(async(req,res)=>{
  const p=z.object({query:z.string().trim().min(1).max(1000),budget:z.number().positive().max(100000).optional(),
    latitude:z.number().min(-90).max(90).optional(),longitude:z.number().min(-180).max(180).optional()}).safeParse(req.body);
  if(!p.success)return res.status(400).json({error:'Invalid search'});
  const filters={...interpretFoodQuery(p.data.query),...(p.data.budget?{maxPrice:p.data.budget}:{}),
    latitude:p.data.latitude,longitude:p.data.longitude};
  res.json({mode:'catalog-ranking',items:await searchFood(pool,filters)});
}));
app.post('/api/orders',auth,role('CUSTOMER'),handleAsync(async(req,res)=>{
  if(!localDemoPayments&&!paymentLinksConfigured())return res.status(503).json({error:'Payments are not configured. No order was placed.'});
  const p=checkoutInput.safeParse(req.body),user=(req as any).user as TokenUser;
  const key=String(req.headers['idempotency-key']||'');
  if(!p.success||key.length<8||key.length>200)return res.status(400).json({error:'Invalid order or idempotency key'});
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const prior=await client.query('SELECT id,status,total_cents/100.0 AS total,created_at FROM orders WHERE customer_id=$1 AND idempotency_key=$2',[user.id,key]);
    if(prior.rowCount){await client.query('COMMIT');return res.json(prior.rows[0]);}
    const q=await quoteCheckout(client,p.data);
    const inserted=await client.query(`INSERT INTO orders(customer_id,restaurant_id,idempotency_key,customer_latitude,customer_longitude,total_cents,
      delivery_address,subtotal_cents,delivery_fee_cents,tax_cents,discount_cents,scheduled_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,status,total_cents/100.0 AS total,created_at,scheduled_at`,
      [user.id,p.data.restaurantId,key,p.data.latitude,p.data.longitude,q.total,p.data.address||null,q.subtotal,q.fee,q.tax,q.discount,p.data.scheduledAt||null]);
    const id=inserted.rows[0].id;
    for(const i of p.data.items){
      const item=q.menu.find(m=>m.id===i.menuItemId);
      await client.query('INSERT INTO order_items(order_id,menu_item_id,quantity,unit_price_cents,instructions) VALUES($1,$2,$3,$4,$5)',
        [id,i.menuItemId,i.quantity,item.price_cents,i.instructions||null]);
    }
    if(localDemoPayments)await client.query("INSERT INTO payments(order_id,provider_ref,status) VALUES($1,$2,'SUCCEEDED')",[id,'local-demo-'+id]);
    await client.query('COMMIT');
    void recordPredictions(pool,id).catch(error=>console.error('Prediction snapshot:',error.message));
    return res.status(201).json({...inserted.rows[0],localDemoPayment:localDemoPayments});
  }catch(error){
    await client.query('ROLLBACK');
    if(error instanceof CheckoutError)return res.status(409).json({error:error.message});
    if((error as {code?:string}).code==='23505'){
      const prior=await pool.query('SELECT id,status,total_cents/100.0 AS total,created_at FROM orders WHERE customer_id=$1 AND idempotency_key=$2',[user.id,key]);
      if(prior.rowCount)return res.json(prior.rows[0]);
    }
    throw error;
  }finally{client.release();}
}));
app.get('/api/orders/mine',auth,role('CUSTOMER'),handleAsync(async(req,res)=>{
  const user=(req as any).user as TokenUser;
  const r=await pool.query(`SELECT o.id,o.status,o.total_cents/100.0 AS total,o.created_at,o.delivery_address,o.scheduled_at,
    o.subtotal_cents/100.0 AS subtotal,o.delivery_fee_cents/100.0 AS delivery_fee,o.tax_cents/100.0 AS tax,
    o.discount_cents/100.0 AS discount,rr.status AS refund_status
    FROM orders o LEFT JOIN refund_requests rr ON rr.order_id=o.id
    WHERE o.customer_id=$1 ORDER BY o.created_at DESC LIMIT 50`,[user.id]);
  res.json({orders:r.rows});
}));
app.get('/api/orders/:id/delivery',auth,handleAsync(async(req,res)=>{
  if(!z.string().uuid().safeParse(req.params.id).success)return res.status(400).json({error:'Invalid order'});
  const user=(req as any).user as TokenUser;
  const result=await pool.query(`SELECT o.id,o.status,o.updated_at,r.name AS restaurant,
    rd.latitude,rd.longitude FROM orders o JOIN restaurants r ON r.id=o.restaurant_id
    LEFT JOIN assignments a ON a.order_id=o.id AND a.state='ACCEPTED'
    LEFT JOIN riders rd ON rd.id=a.rider_id
    WHERE o.id=$1 AND (o.customer_id=$2 OR r.owner_id=$2 OR rd.user_id=$2 OR $3='ADMIN')`,[req.params.id,user.id,user.role]);
  return result.rowCount?res.json(result.rows[0]):res.status(404).json({error:'Order not found'});
}));
app.get('/api/orders/:id',auth,handleAsync(async(req,res)=>{
  if(!z.string().uuid().safeParse(req.params.id).success)return res.status(400).json({error:'Invalid order'});
  const user=(req as any).user as TokenUser;
  const r=await pool.query(`SELECT o.id,o.status,o.total_cents/100.0 AS total,o.created_at FROM orders o WHERE o.id=$1
    AND (o.customer_id=$2 OR EXISTS(SELECT 1 FROM assignments a JOIN riders rd ON rd.id=a.rider_id WHERE a.order_id=o.id AND rd.user_id=$2)
    OR EXISTS(SELECT 1 FROM restaurants x WHERE x.id=o.restaurant_id AND x.owner_id=$2) OR $3='ADMIN')`,[req.params.id,user.id,user.role]);
  if(!r.rowCount)return res.status(404).json({error:'Order not found'});
  res.json({...r.rows[0],eta:(await orderPrediction(pool,String(req.params.id)))?.eta});
}));
app.post('/api/orders/:id/status',auth,role('CUSTOMER','RESTAURANT','RIDER','ADMIN'),
  (req,res,next)=>['RESTAURANT','RIDER'].includes((req as any).user.role)?approvedPartner(req,res,next):next(),handleAsync(async(req,res)=>{
  const p=z.object({status:z.enum(['ACCEPTED','PREPARING','READY','PICKED_UP','DELIVERED','CANCELLED'])}).safeParse(req.body);
  if(!p.success || !z.string().uuid().safeParse(req.params.id).success)return res.status(400).json({error:'Invalid order or status'});
  try{return res.json(await transitionOrder(pool,String(req.params.id),p.data.status,(req as any).user));}
  catch(error){const code=error instanceof Error?error.message:'';if(code==='NOT_FOUND')return res.status(404).json({error:'Order not found'});if(code==='FORBIDDEN')return res.status(403).json({error:'This action is not available for this account'});if(['INVALID_TRANSITION','PAYMENT_REQUIRED','SCHEDULE_NOT_DUE'].includes(code))return res.status(409).json({error:code==='PAYMENT_REQUIRED'?'Payment confirmation required':code==='SCHEDULE_NOT_DUE'?'Scheduled order can be accepted within 30 minutes of delivery':'Invalid status transition'});throw error;}
}));
app.get('/api/orders/:id/track',auth,trackingStream(pool));
app.get('/api/restaurant/orders',auth,role('RESTAURANT'),approvedPartner,handleAsync(async(req,res)=>{
  const user=(req as any).user as TokenUser;
  const r=await pool.query(`SELECT o.id,o.status,o.total_cents/100.0 AS total,o.created_at,o.delivery_address,o.scheduled_at,
    EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status='SUCCEEDED') AS paid,
    (SELECT json_agg(json_build_object('name',m.name,'quantity',i.quantity,'instructions',i.instructions))
      FROM order_items i JOIN menu_items m ON m.id=i.menu_item_id WHERE i.order_id=o.id) AS items
    FROM orders o JOIN restaurants r ON r.id=o.restaurant_id WHERE r.owner_id=$1 ORDER BY o.created_at DESC LIMIT 100`,[user.id]);
  res.json({orders:r.rows});
}));
app.get('/api/riders/me/offers',auth,role('RIDER'),approvedPartner,handleAsync(async(req,res)=>{const user=(req as any).user as TokenUser;const r=await pool.query("SELECT d.id AS offer_id,d.order_id FROM delivery_offers d JOIN riders r ON r.id=d.rider_id WHERE r.user_id=$1 AND d.status='PENDING' AND d.expires_at>now() ORDER BY d.created_at",[user.id]);res.json({offers:r.rows})}));
app.post('/api/payments/webhook',handleAsync(async(req,res)=>{const secret=process.env.PAYMENT_WEBHOOK_SECRET,header=String(req.headers['x-signature']||''),parts=Object.fromEntries(header.split(',').map(v=>v.trim().split('=')));const t=Number(parts.t),v1=String(parts.v1||'');if(!secret||!Buffer.isBuffer((req as any).rawBody)||!Number.isFinite(t)||Math.abs(Date.now()/1000-t)>300||!/^[a-f0-9]{64}$/i.test(v1))return res.status(401).json({error:'Invalid webhook signature'});const expected=createHmac('sha256',secret).update(`${t}.`).update((req as any).rawBody).digest();const supplied=Buffer.from(v1,'hex');if(expected.length!==supplied.length||!timingSafeEqual(expected,supplied))return res.status(401).json({error:'Invalid webhook signature'});const p=z.object({id:z.string().min(1),type:z.literal('payment.succeeded'),order_id:z.string().uuid(),amount_cents:z.number().int().positive()}).safeParse(req.body);if(!p.success)return res.status(400).json({error:'Invalid payment event'});const c=await pool.connect();try{await c.query('BEGIN');const event=await c.query('INSERT INTO payment_events(provider_event_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING provider_event_id',[p.data.id]);if(!event.rowCount){await c.query('COMMIT');return res.json({received:true,duplicate:true})}const order=await c.query('SELECT total_cents FROM orders WHERE id=$1 FOR UPDATE',[p.data.order_id]);if(!order.rowCount||Number(order.rows[0].total_cents)!==p.data.amount_cents)throw Error('AMOUNT_MISMATCH');await c.query("INSERT INTO payments(order_id,provider_ref,status) VALUES($1,$2,'SUCCEEDED') ON CONFLICT(order_id) DO UPDATE SET status='SUCCEEDED'",[p.data.order_id,p.data.id]);await c.query('COMMIT');res.json({received:true})}catch(e){await c.query('ROLLBACK');res.status(400).json({error:e instanceof Error&&e.message==='AMOUNT_MISMATCH'?'Order or amount mismatch':'Payment event failed'})}finally{c.release()}}));
app.get('/api/analytics/summary',auth,role('ADMIN'),handleAsync(async(_,res)=>{const r=await pool.query("SELECT count(*) FILTER(WHERE created_at::date=current_date) AS orders_today,count(*) FILTER(WHERE status NOT IN ('DELIVERED','CANCELLED')) AS active_orders,count(*) FILTER(WHERE status='DELIVERED') AS completed_orders FROM orders");res.json(r.rows[0])}));
app.use('/api/riders',auth,role('RIDER'),approvedPartner,riderRouter(pool));
app.use('/api/restaurant',auth,role('RESTAURANT'),approvedPartner,restaurantRouter(pool));
app.use('/api/admin',auth,role('ADMIN'),adminRouter(pool));
app.use('/api/ai',auth,aiRouter(pool));
app.post('/api/support/ask',auth,supportHandler(pool));
app.use('/api/payments',auth,role('CUSTOMER'),paymentRouter(pool));
app.use((error: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => { if (res.headersSent) { next(error); return; } console.error(error); res.status(500).json({error: 'The request could not be completed. Please try again.'}); });
export default app;
if(!process.env.VERCEL)app.listen(Number(process.env.PORT)||4000,()=>console.log('Tomato Live API listening on 4000'));




