import {Pool} from 'pg';
import {readFile} from 'node:fs/promises';
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL required');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1}),c=await pool.connect();
try{
 await c.query('BEGIN');
 for(const file of ['009_partner_approval.sql','010_account_security.sql'])
   await c.query(await readFile('backend/migrations/'+file,'utf8'));
 await c.query('COMMIT');console.log('Launch security migrations applied');
}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();await pool.end();}
