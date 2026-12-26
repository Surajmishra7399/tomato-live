import { Pool } from 'pg';
import { readFile } from 'node:fs/promises';
if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL is required');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1});
const client=await pool.connect();
try {
  await client.query('BEGIN');
  const file=process.argv[2]==='test-checkout'?'007_test_checkout.sql':'006_checkout.sql';
  await client.query(await readFile('backend/migrations/'+file,'utf8'));
  await client.query('COMMIT');
  console.log('Checkout migration applied');
}catch(e){await client.query('ROLLBACK');throw e;}
finally{client.release();await pool.end();}
