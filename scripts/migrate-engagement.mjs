import { Pool } from 'pg';
import { readFile } from 'node:fs/promises';
if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL is required');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1});
const client=await pool.connect();
try{
  await client.query('BEGIN');
  await client.query(await readFile('backend/migrations/008_customer_engagement.sql','utf8'));
  await client.query('COMMIT');
  console.log('Customer engagement migration applied');
}catch(e){await client.query('ROLLBACK');throw e;}
finally{client.release();await pool.end();}
