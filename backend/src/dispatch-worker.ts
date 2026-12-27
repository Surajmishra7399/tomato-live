import 'dotenv/config';
import { Pool } from 'pg';
import { startDispatchWorker } from './dispatch-runner.js';
import { Redis } from 'ioredis';
import { redisConnection, dispatchQueue } from './dispatch-queue.js';

const pool=new Pool({connectionString:process.env.DATABASE_URL});
const worker=await startDispatchWorker(pool);
const heartbeat=new Redis({...redisConnection(),lazyConnect:true});
async function beat(){try{await heartbeat.set('tomato:dispatch:heartbeat',new Date().toISOString(),'EX',30);}catch(e){console.error('Worker heartbeat unavailable');}}
await beat();
const timer=setInterval(()=>void beat(),10000);
console.log('Tomato Live dispatch worker running');
async function close(){clearInterval(timer);heartbeat.disconnect();await worker.close();await dispatchQueue().close();await pool.end();}
process.once('SIGINT',()=>void close());
process.once('SIGTERM',()=>void close());
