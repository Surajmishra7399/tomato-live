import {Pool} from 'pg';
import bcrypt from 'bcryptjs';
if(process.env.CONFIRM_ADMIN_CONVERSION!=='true'||!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD||!process.env.DATABASE_URL)
  throw Error('Explicit confirmation and credentials required');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1}),c=await pool.connect();
try{
 const hash=await bcrypt.hash(process.env.ADMIN_PASSWORD,12);
 await c.query('BEGIN');
 const q=await c.query('SELECT id,role FROM users WHERE email=$1 FOR UPDATE',[process.env.ADMIN_EMAIL.toLowerCase()]);
 if(q.rowCount!==1||q.rows[0].role!=='CUSTOMER')throw Error('Expected an existing customer account');
 if((await c.query("SELECT 1 FROM users WHERE role='ADMIN' LIMIT 1")).rowCount)throw Error('An administrator already exists; review manually');
 await c.query("UPDATE users SET role='ADMIN',password_hash=$2,token_version=token_version+1 WHERE id=$1",[q.rows[0].id,hash]);
 await c.query('DELETE FROM auth_tokens WHERE user_id=$1',[q.rows[0].id]);
 await c.query("INSERT INTO audit_events(action,subject_id,details) VALUES('ADMIN_CONVERSION',$1,'{}')",[q.rows[0].id]);
 await c.query('COMMIT');console.log('Approved administrator conversion completed; sessions revoked');
}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();await pool.end();}
