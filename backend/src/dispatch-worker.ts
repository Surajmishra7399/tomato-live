import 'dotenv/config';
import { Pool } from 'pg';
import { startDispatchWorker } from './dispatch-runner.js';
import { dispatchQueue } from './dispatch-queue.js';

const pool=new Pool({connectionString:process.env.DATABASE_URL});
const worker=await startDispatchWorker(pool);
console.log('Tomato Live dispatch worker running');
async function close(){await worker.close();await dispatchQueue().close();await pool.end();}
process.once('SIGINT',()=>void close());
process.once('SIGTERM',()=>void close());
