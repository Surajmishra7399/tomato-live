import { Pool } from 'pg';
import { readFile } from 'node:fs/promises';

if(!process.env.DATABASE_URL)throw new Error('Hosted database URL is required');
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const client=await pool.connect();
try {
  await client.query('BEGIN');
  const existing=await client.query("SELECT to_regclass('public.users') AS users");
  if(!existing.rows[0].users) {
    await client.query(await readFile('backend/schema.sql','utf8'));
    console.log('Hosted schema initialized');
  } else {
    for(const file of ['001_dispatch.sql','002_order_history.sql','003_ai_data.sql','004_predictions.sql','005_payment_links.sql'])
      await client.query(await readFile('backend/migrations/'+file,'utf8'));
    console.log('Hosted migrations applied');
  }
  const menu=await client.query('SELECT 1 FROM menu_items LIMIT 1');
  if(!menu.rowCount) {
    await client.query(await readFile('backend/seed-demo.sql','utf8'));
    console.log('Public demonstration catalog initialized');
  }
  await client.query('COMMIT');
} catch(error){await client.query('ROLLBACK');throw error;}
finally{client.release();await pool.end();}
