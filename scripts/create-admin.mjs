import 'dotenv/config';
import {Pool} from 'pg';
import bcrypt from 'bcryptjs';
const email=process.env.ADMIN_EMAIL?.trim().toLowerCase(),password=process.env.ADMIN_PASSWORD;
if(!email||!/^\S+@\S+\.\S+$/.test(email)||!password||Buffer.byteLength(password)<12||Buffer.byteLength(password)>72)
  throw Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (12–72 bytes) securely for this process');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1});
try{
  const hash=await bcrypt.hash(password,12);
  await pool.query("INSERT INTO users(email,password_hash,role) VALUES($1,$2,'ADMIN')",[email,hash]);
  console.log('Administrator created. Verify the email through account recovery if verification is enabled.');
}finally{await pool.end();}
