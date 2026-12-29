import {Pool} from 'pg';
import {readFile} from 'node:fs/promises';
if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1});
try{
  await pool.query(await readFile(new URL('../backend/migrations/011_scheduled_orders.sql',import.meta.url),'utf8'));
  console.log('Scheduled order column ready');
}finally{await pool.end();}
