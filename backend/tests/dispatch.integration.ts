import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { dispatchOrder, respondToOffer } from '../src/dispatch.js';
import { transitionOrder } from '../src/order-workflow.js';

// Run against a local PostgreSQL database. All fixtures live in a temporary schema.
const connectionString=process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');
const schema='dispatch_check_'+randomUUID().replaceAll('-','');
const root=new Pool({connectionString});
const db=new Pool({connectionString,options:'-c search_path='+schema+',public'});
let created=false;
try {
  await root.query('CREATE SCHEMA '+schema);
  created=true;
  await db.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
  async function user(role:string) {
    const r=await db.query('INSERT INTO users(email,password_hash,role) VALUES($1,$2,$3) RETURNING id',
      [randomUUID()+'@example.test','fixture',role]);
    return r.rows[0].id as string;
  }
  const customer=await user('CUSTOMER'), owner=await user('RESTAURANT');
  const restaurant=(await db.query('INSERT INTO restaurants(owner_id,name,latitude,longitude,is_open) VALUES($1,$2,23.26,77.41,true) RETURNING id',[owner,'Test kitchen'])).rows[0].id as string;
  const riders=[];
  for (const longitude of [77.411,77.412]) {
    const userId=await user('RIDER');
    const id=(await db.query('INSERT INTO riders(user_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,23.26,$2,now()) RETURNING id',[userId,longitude])).rows[0].id as string;
    riders.push({id,userId});
  }
  await db.query("INSERT INTO partner_approvals(user_id,status) SELECT id,'APPROVED' FROM users WHERE role IN ('RESTAURANT','RIDER')");
  const orders:string[]=[];
  for (let i=0;i<3;i++) {
    orders.push((await db.query(`INSERT INTO orders(customer_id,restaurant_id,status,idempotency_key,customer_latitude,customer_longitude)
      VALUES($1,$2,'READY',$3,23.27,77.42) RETURNING id`,[customer,restaurant,randomUUID()])).rows[0].id);
  }
  await Promise.all(orders.map(id=>dispatchOrder(db,id)));
  for (const id of orders) await dispatchOrder(db,id);
  const offers=(await db.query("SELECT id,order_id,rider_id FROM delivery_offers WHERE status='PENDING' ORDER BY created_at")).rows;
  assert.equal(offers.length,2,'capacity limits concurrent offers');
  assert.equal(new Set(offers.map(o=>o.rider_id)).size,2);
  const first=offers[0], second=offers[1];
  const firstRider=riders.find(r=>r.id===first.rider_id)!;
  const secondRider=riders.find(r=>r.id===second.rider_id)!;
  await respondToOffer(db,firstRider.id,firstRider.userId,first.id,true);
  await respondToOffer(db,secondRider.id,secondRider.userId,second.id,false);
  await dispatchOrder(db,second.order_id);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM delivery_offers WHERE order_id=$1 AND status='PENDING'",[second.order_id])).rows[0].n,0);
  const actor={id:firstRider.userId,role:'RIDER'};
  await transitionOrder(db,first.order_id,'PICKED_UP',actor);
  await transitionOrder(db,first.order_id,'DELIVERED',actor);
  await dispatchOrder(db,second.order_id);
  const retry=(await db.query("SELECT id,rider_id FROM delivery_offers WHERE order_id=$1 AND status='PENDING'",[second.order_id])).rows[0];
  assert.equal(retry.rider_id,firstRider.id,'rejection retries with an available rider');
  await respondToOffer(db,firstRider.id,firstRider.userId,retry.id,true);
  assert.equal((await db.query("SELECT state FROM assignments WHERE order_id=$1",[first.order_id])).rows[0].state,'COMPLETED');
  console.log('Dispatch integration passed');
} finally {
  await db.end();
  if (created) await root.query('DROP SCHEMA '+schema+' CASCADE');
  await root.end();
}
