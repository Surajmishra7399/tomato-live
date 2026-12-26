import { waitUntil } from '@vercel/functions';
import type { Pool } from 'pg';
import { Redis } from 'ioredis';
import { startDispatchWorker } from './dispatch-runner.js';

/** Run a bounded queue consumer after the response. Rider pings and new ready
 * orders wake another consumer when work remains. */
export function kickVercelDispatch(pool:Pool,checkForWork=false) {
  if(!process.env.VERCEL)return;
  const work=async()=>{
    if(checkForWork) {
      const pending=await pool.query(`SELECT EXISTS(SELECT 1 FROM orders WHERE status='READY')
        OR EXISTS(SELECT 1 FROM payment_links WHERE status='PENDING') AS pending`);
      if(!pending.rows[0].pending)return;
    }
    const redis=new Redis(process.env.REDIS_URL||'redis://127.0.0.1:6379',{maxRetriesPerRequest:1,connectTimeout:2000});
    let acquired:string|null;
    try {acquired=await redis.set('tomato:dispatch:consumer-window','1','EX',55,'NX');}
    finally {redis.disconnect();}
    if(!acquired)return;
    const worker=await startDispatchWorker(pool);
    try {await new Promise(resolve=>setTimeout(resolve,45000));}
    finally {await worker.close();}
  };
  waitUntil(work().catch(error=>console.error('Dispatch window:',error instanceof Error?error.message:'Unavailable')));
}
