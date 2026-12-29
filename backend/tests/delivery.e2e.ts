import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { Pool } from 'pg';
import { Queue } from 'bullmq';
import { redisConnection } from '../src/dispatch-queue.js';

// Runs a real API and worker with an isolated database schema and queue.
const connectionString=process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');
const suffix=randomUUID().replaceAll('-','');
const schema='delivery_check_'+suffix, queueName='delivery-check-'+suffix;
const root=new Pool({connectionString});
const db=new Pool({connectionString,options:'-c search_path='+schema+',public'});
const children:ChildProcess[]=[];
const queue=new Queue(queueName,{connection:redisConnection()});
const provider=createHttpServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  const input=JSON.parse(body),last=input.messages.at(-1);
  const id=String(input.messages[1]?.content||'').match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0];
  const message=last.role==='tool'?{content:'Recorded status is '+JSON.parse(last.content).status}:
    {content:null,tool_calls:[{id:'test-call',type:'function',function:{name:'getOrderStatus',arguments:JSON.stringify({orderId:id})}}]};
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message}]}));
});
let paymentLink:any;
let linkCount=0;
const payments=createHttpServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  if(req.method==='POST'&&req.url?.endsWith('/refund')){
    const input=JSON.parse(body);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({id:'rfnd_fixture',payment_id:'pay_fixture',amount:input.amount,status:'processed'}));return;
  }
  if(req.method==='POST') {
    const input=JSON.parse(body);
    linkCount++;
    paymentLink={...input,id:linkCount===1?'plink_fixture':'plink_fixture'+linkCount,short_url:'https://rzp.io/i/fixture',status:'created',amount_paid:0};
  }
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(paymentLink));
});
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
let created=false;
async function freePort() {
  const server=createServer();
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=(server.address() as {port:number}).port;
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  return port;
}
async function waitFor<T>(fn:()=>Promise<T|undefined>,label:string):Promise<T> {
  const deadline=Date.now()+30000;
  while(Date.now()<deadline) {const result=await fn().catch(()=>undefined);if(result!==undefined)return result;await sleep(250);}
  throw new Error('Timed out: '+label);
}
try {
  await root.query('CREATE SCHEMA '+schema);created=true;
  await db.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
  await new Promise<void>(resolve=>provider.listen(0,'127.0.0.1',resolve));
  await new Promise<void>(resolve=>payments.listen(0,'127.0.0.1',resolve));
  const providerPort=(provider.address() as {port:number}).port;
  const paymentPort=(payments.address() as {port:number}).port;
  const port=await freePort(),url=new URL(connectionString);
  url.searchParams.set('options','-c search_path='+schema+',public');
  const env:NodeJS.ProcessEnv={...process.env,DATABASE_URL:url.toString(),PORT:String(port),NODE_ENV:'development',
    LOCAL_DEMO_PAYMENTS:'true',DISPATCH_QUEUE_NAME:queueName,AI_PROVIDER:'openai-compatible',
    AI_MODEL:'integration-fixture',AI_BASE_URL:'http://127.0.0.1:'+providerPort,AI_API_KEY:'',
    RAZORPAY_KEY_ID:'fixture',RAZORPAY_KEY_SECRET:'fixture',RAZORPAY_WEBHOOK_SECRET:'fixture-webhook',RAZORPAY_API_BASE:'http://127.0.0.1:'+paymentPort};
  delete env.VERCEL;
  for (const entry of ['src/index.ts','src/dispatch-worker.ts']) {
    const child=spawn(process.execPath,['--import','tsx',entry],{cwd:new URL('..',import.meta.url),env,stdio:'ignore'});
    children.push(child);
  }
  const base='http://127.0.0.1:'+port;
  await waitFor(async()=>{const r=await fetch(base+'/health');return r.ok?true:undefined;},'API startup');
  async function call(path:string,body?:unknown,token?:string,extra:Record<string,string>={}) {
    const response=await fetch(base+path,{method:body===undefined?'GET':'POST',
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...extra},
      ...(body===undefined?{}:{body:JSON.stringify(body)})});
    const result:any=await response.json();
    if(!response.ok)throw new Error(path+' '+response.status+' '+JSON.stringify(result));
    return result;
  }
  async function account(role:string) {
    const email=role.toLowerCase()+'-'+suffix+'@example.test',password='local-test-password';
    await call('/api/auth/register',{email,password,role});
    return (await call('/api/auth/login',{email,password})).token as string;
  }
  const restaurant=await account('RESTAURANT'),rider=await account('RIDER'),customer=await account('CUSTOMER');
  await db.query("INSERT INTO partner_approvals(user_id,status) SELECT id,'APPROVED' FROM users WHERE role IN ('RESTAURANT','RIDER')");
  const location={latitude:23.26,longitude:77.41};
  const sampleId='8e50a3f0-2500-4000-8000-000000000001';
  await db.query("INSERT INTO restaurants(id,name,latitude,longitude,is_open) VALUES($1,'Sample',23.26,77.41,true)",[sampleId]);
  const sampleDish=(await db.query("INSERT INTO menu_items(restaurant_id,name,price_cents) VALUES($1,'Sample thali',22900) RETURNING id",[sampleId])).rows[0].id;
  const testCart={restaurantId:sampleId,items:[{menuItemId:sampleDish,quantity:1}],...location,address:'12 Test Street, Bhopal'};
  assert.equal((await call('/api/checkout/quote',{...testCart,testMode:true},customer)).total,229);
  assert.equal((await call('/api/checkout/quote',{...testCart,testMode:true,latitude:23.213044561671182,longitude:77.39357114087966},customer)).total,229);
  assert.equal((await call('/api/checkout/test-order',testCart,customer,{'Idempotency-Key':'test-'+suffix})).testOrder,true);
  const testHistory=await call('/api/checkout/test-orders',undefined,customer);
  assert.equal(testHistory.length,1);assert.equal(testHistory[0].items[0].name,'Sample thali');
  await db.query('DELETE FROM menu_items WHERE id=$1',[sampleDish]);
  await db.query('DELETE FROM restaurants WHERE id=$1',[sampleId]);
  const kitchen=await call('/api/restaurant/me',{name:'Integration kitchen',...location},restaurant);
  const dish=await call('/api/restaurant/me/menu',{name:'Test biryani',price:250,category:'Lunch',vegetarian:false,spicy:false},restaurant);
  assert.equal((await call('/api/restaurant/me/insights',undefined,restaurant)).summary.orders,0);
  assert.equal((await call('/api/riders/me/insights',undefined,rider)).completed,0);
  await call('/api/restaurant/me/availability',{open:true},restaurant);
  const saved=await call('/api/checkout/addresses',{label:'Home',address:'12 Test Street, Bhopal',...location},customer);
  assert.equal((await call('/api/checkout/addresses',undefined,customer))[0].id,saved.id);
  const updated=await fetch(base+'/api/checkout/addresses/'+saved.id,{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+customer},
    body:JSON.stringify({label:'Work',address:'12 Test Street, Bhopal',...location})});
  assert.equal(updated.status,200);assert.equal((await updated.json() as any).label,'Work');
  const denied=await fetch(base+'/api/checkout/addresses/'+saved.id,{method:'DELETE',headers:{Authorization:'Bearer '+restaurant}});
  assert.equal(denied.status,403);
  const deleted=await fetch(base+'/api/checkout/addresses/'+saved.id,{method:'DELETE',headers:{Authorization:'Bearer '+customer}});
  assert.equal(deleted.status,200);
  const quote=await call('/api/checkout/quote',{restaurantId:kitchen.id,items:[{menuItemId:dish.id,quantity:2}],...location,address:saved.address},customer);
  assert.equal(quote.total,500);
  const scheduledQuote=await call('/api/checkout/quote',{restaurantId:kitchen.id,items:[{menuItemId:dish.id,quantity:2}],...location,address:saved.address,scheduledAt:new Date(Date.now()+3600000).toISOString()},customer);
  assert.equal(scheduledQuote.total,500);
  const invalidSchedule=await fetch(base+'/api/checkout/quote',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+customer},
    body:JSON.stringify({restaurantId:kitchen.id,items:[{menuItemId:dish.id,quantity:1}],...location,scheduledAt:new Date(Date.now()+60000).toISOString()})});
  assert.equal(invalidSchedule.status,409);
  const outside=await fetch(base+'/api/checkout/quote',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+customer},
    body:JSON.stringify({restaurantId:kitchen.id,items:[{menuItemId:dish.id,quantity:1}],latitude:28.6,longitude:77.2})});
  assert.equal(outside.status,409);
  assert.ok((await call('/api/catalog/restaurants')).some((r:any)=>r.id===kitchen.id));
  assert.equal((await call('/api/catalog/restaurants/'+kitchen.id)).menu[0].id,dish.id);
  const favorite=await fetch(base+'/api/engagement/favorites/'+kitchen.id,{method:'PUT',headers:{Authorization:'Bearer '+customer}});
  assert.equal(favorite.status,200);
  assert.equal((await call('/api/engagement/favorites',undefined,customer))[0].id,kitchen.id);
  assert.equal((await call('/api/ai/search',{query:'biryani under ₹300',...location})).items[0].id,dish.id);
  await call('/api/riders/me/availability',{online:true,...location},rider);
  const order=await call('/api/orders',{restaurantId:kitchen.id,items:[{menuItemId:dish.id,quantity:1}],...location},customer,{'Idempotency-Key':suffix});
  assert.equal(order.localDemoPayment,false);
  assert.equal((await call('/api/payments/orders/'+order.id+'/link',{},customer)).status,'PENDING');
  paymentLink.status='paid';paymentLink.amount_paid=paymentLink.amount;
  const webhook=JSON.stringify({event:'payment_link.paid',payload:{payment_link:{entity:{id:'plink_fixture',reference_id:order.id}}}});
  const signature=createHmac('sha256','fixture-webhook').update(webhook).digest('hex');
  const invalidHook=await fetch(base+'/api/razorpay-webhook',{method:'POST',headers:{'Content-Type':'application/json','X-Razorpay-Signature':'0'.repeat(64)},body:webhook});
  assert.equal(invalidHook.status,401);
  const hook=await fetch(base+'/api/razorpay-webhook',{method:'POST',headers:{'Content-Type':'application/json','X-Razorpay-Signature':signature},body:webhook});
  assert.equal(hook.status,200);
  assert.equal((await call('/api/payments/orders/'+order.id+'/confirm',{},customer)).status,'PAID');
  assert.equal((await call('/api/ai/orders/'+order.id+'/eta',undefined,customer)).method,'baseline');
  assert.equal((await call('/api/ai/orders/'+order.id+'/delay-risk',undefined,customer)).method,'heuristic');
  assert.ok((await call('/api/ai/restaurants/'+kitchen.id+'/insights',undefined,restaurant)).demand);
  for (const status of ['ACCEPTED','PREPARING','READY']) await call('/api/orders/'+order.id+'/status',{status},restaurant);
  const offer=await waitFor(async()=>{const state=await call('/api/riders/me',undefined,rider);return state.offers[0]?{riderId:state.rider.id,...state.offers[0]}:undefined;},'dispatch offer');
  await call('/api/riders/'+offer.riderId+'/offers/'+offer.offer_id+'/accept',{},rider);
  await call('/api/orders/'+order.id+'/status',{status:'PICKED_UP'},rider);
  await call('/api/orders/'+order.id+'/status',{status:'DELIVERED'},rider);
  assert.equal((await call('/api/engagement/reviews',{orderId:order.id,rating:5,comment:'Good meal'},customer)).saved,true);
  assert.equal((await call('/api/catalog/restaurants/'+kitchen.id)).reviews[0].rating,5);
  assert.equal((await call('/api/engagement/orders/'+order.id+'/reorder',undefined,customer))[0].id,dish.id);
  assert.ok((await call('/api/engagement/support',{orderId:order.id,message:'Please send my receipt'},customer)).id);
  assert.equal((await call('/api/engagement/support',undefined,customer)).length,1);
  assert.equal((await call('/api/orders/'+order.id+'/delivery',undefined,customer)).status,'DELIVERED');
  assert.equal((await call('/api/riders/me/history',undefined,rider)).deliveries[0].id,order.id);
  const stream=await fetch(base+'/api/orders/'+order.id+'/track',{headers:{Authorization:'Bearer '+customer}});
  assert.match(await stream.text(),/data: .*"status":"DELIVERED"/);
  assert.equal((await call('/api/riders/me/insights',undefined,rider)).completed,1);
  assert.equal((await call('/api/restaurant/me/insights',undefined,restaurant)).summary.delivered,1);
  assert.equal((await call('/api/ai/recommendations',{},customer)).items[0].id,dish.id);
  assert.match((await call('/api/support/ask',{question:'Where is order '+order.id,orderId:order.id},customer)).answer,/DELIVERED/);
  const adminEmail='admin-'+suffix+'@example.test';
  await db.query("INSERT INTO users(email,password_hash,role) SELECT $1,password_hash,'ADMIN' FROM users WHERE email=$2",
    [adminEmail,'customer-'+suffix+'@example.test']);
  const admin=(await call('/api/auth/login',{email:adminEmail,password:'local-test-password'})).token;
  const riderUser=(await db.query("SELECT id FROM users WHERE role='RIDER' LIMIT 1")).rows[0].id;
  const unreviewed=await fetch(base+'/api/admin/partners/'+riderUser,{method:'PATCH',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+admin},
    body:JSON.stringify({status:'APPROVED',reason:'Missing review checklist'})});
  assert.equal(unreviewed.status,400);
  const cancelled=await call('/api/orders',{restaurantId:kitchen.id,items:[{menuItemId:dish.id,quantity:1}],...location},customer,{'Idempotency-Key':suffix+'-refund'});
  await call('/api/payments/orders/'+cancelled.id+'/link',{},customer);
  paymentLink.status='paid';paymentLink.amount_paid=paymentLink.amount;
  paymentLink.payments=[{payment_id:'pay_fixture',status:'captured',amount:paymentLink.amount}];
  await call('/api/payments/orders/'+cancelled.id+'/confirm',{},customer);
  await call('/api/orders/'+cancelled.id+'/status',{status:'CANCELLED'},customer);
  assert.equal((await call('/api/admin/refunds/'+cancelled.id+'/process',{},admin)).status,'REFUNDED');
  assert.equal((await call('/api/admin/support',undefined,admin)).length,1);
  assert.equal((await call('/api/admin/overview',undefined,admin)).summary.completed_orders,1);
  assert.ok((await call('/api/ai/admin/operations-insights',undefined,admin)).zones.length);
  assert.ok(Array.isArray((await call('/api/ai/admin/demand-forecast',undefined,admin)).forecast));
  assert.ok(Array.isArray((await call('/api/ai/admin/evaluation',undefined,admin)).observed));
  console.log('Delivery API and BullMQ integration passed');
} finally {
  provider.close();
  payments.close();
  for (const child of children) child.kill();
  await Promise.all(children.map(child=>child.exitCode!==null||child.signalCode!==null?Promise.resolve():new Promise<void>(resolve=>child.once('exit',()=>resolve()))));
  try {await queue.obliterate({force:true});} finally {await queue.close();}
  await db.end();
  if(created)await root.query('DROP SCHEMA '+schema+' CASCADE');
  await root.end();
}
