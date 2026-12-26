import { Worker } from 'bullmq';
import type { Pool } from 'pg';
import { dispatchOrder } from './dispatch.js';
import { dispatchQueue, dispatchQueueName, redisConnection } from './dispatch-queue.js';
import { paymentLinksConfigured, reconcilePayment } from './payment-links.js';

export async function startDispatchWorker(pool:Pool) {
  const queue=dispatchQueue();
  let lastPrune=0,lastPaymentCheck=0;
  const worker=new Worker(dispatchQueueName,async job=>{
    if(job.name==='order'){await dispatchOrder(pool,String(job.data.orderId));return;}
    if(job.name!=='sweep')return;
    await pool.query("UPDATE riders SET is_online=false WHERE is_online AND (last_seen_at IS NULL OR last_seen_at<=now()-interval '60 seconds')");
    if(Date.now()-lastPrune>3600000) {
      await pool.query("DELETE FROM rider_locations WHERE recorded_at<now()-interval '24 hours'");
      lastPrune=Date.now();
    }
    if(paymentLinksConfigured()&&Date.now()-lastPaymentCheck>30000) {
      lastPaymentCheck=Date.now();
      const pending=await pool.query("SELECT order_id FROM payment_links WHERE status='PENDING' ORDER BY updated_at LIMIT 50");
      for(const row of pending.rows) {
        try{await reconcilePayment(pool,row.order_id);}catch(error){console.error('Payment reconciliation:',error instanceof Error?error.message:'Unavailable');}
      }
    }
    const ready=await pool.query(`SELECT o.id FROM orders o WHERE o.status='READY'
      AND NOT EXISTS (SELECT 1 FROM delivery_offers d JOIN riders r ON r.id=d.rider_id
        WHERE d.order_id=o.id AND d.status='PENDING' AND d.expires_at>now()
        AND r.is_online AND r.last_seen_at>now()-interval '60 seconds')
      ORDER BY o.created_at LIMIT 500`);
    if(ready.rowCount)await queue.addBulk(ready.rows.map(row=>({
      name:'order',data:{orderId:row.id},opts:{jobId:'dispatch-'+row.id}
    })));
  },{connection:redisConnection(true),concurrency:8});
  worker.on('failed',(job,error)=>console.error('Dispatch job failed',job?.id,error.message));
  worker.on('error',error=>console.error('Dispatch worker:',error.message));
  await queue.upsertJobScheduler('dispatch-sweep',{every:5000},{name:'sweep',data:{}});
  return worker;
}
