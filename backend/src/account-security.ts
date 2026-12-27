import { Router, type Request, type Response, type NextFunction } from 'express';
import type {Pool} from 'pg';
import {randomBytes,createHash} from 'node:crypto';
import {z} from 'zod';
import bcrypt from 'bcryptjs';
import {Redis} from 'ioredis';
import {redisConnection} from './dispatch-queue.js';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req,res).catch(next)};
export const emailConfigured=()=>Boolean(process.env.RESEND_API_KEY&&process.env.AUTH_EMAIL_FROM&&process.env.APP_ORIGIN);
let limiter:Redis|undefined;
export const distributedAuthLimit=(req:Request,res:Response,next:NextFunction)=>{
  if(process.env.NODE_ENV!=='production')return next();
  if(!limiter)limiter=new Redis({...redisConnection(),lazyConnect:true,connectTimeout:2000,maxRetriesPerRequest:1});
  const key='tomato:auth:limit:'+hash(req.ip||req.socket.remoteAddress||'unknown');
  void limiter.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",1,key)
    .then(n=>Number(n)>30?res.status(429).json({error:'Too many attempts. Try again later.'}):next())
    .catch(()=>res.status(503).json({error:'Account service temporarily unavailable'}));
};
export async function sendAccountLink(pool:Pool,userId:string,email:string,purpose:'VERIFY'|'RESET'){
  if(!emailConfigured())throw Error('Email service is not configured');
  const origin=new URL(process.env.APP_ORIGIN!);
  if(origin.protocol!=='https:'&&origin.hostname!=='localhost')throw Error('Invalid app origin');
  const token=randomBytes(32).toString('hex');
  await pool.query(`INSERT INTO auth_tokens(token_hash,user_id,purpose,expires_at)
    VALUES($1,$2,$3,now()+interval '30 minutes')`,[hash(token),userId,purpose]);
  const link=origin.origin+'/#auth='+purpose.toLowerCase()+'&token='+token;
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{
    Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({from:process.env.AUTH_EMAIL_FROM,to:[email],subject:purpose==='VERIFY'?'Verify your Tomato Live email':'Reset your Tomato Live password',
      text:'Open this link within 30 minutes: '+link}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Email delivery unavailable');
}
export function accountRouter(pool:Pool){
  const r=Router();
  r.post('/recover',distributedAuthLimit,wrap(async(req,res)=>{
    const p=z.object({email:z.string().email().max(254),purpose:z.enum(['VERIFY','RESET'])}).safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Invalid request'});
    if(!emailConfigured())return res.status(503).json({error:'Email service is not configured'});
    const q=await pool.query('SELECT id,email,email_verified_at FROM users WHERE email=$1',[p.data.email.toLowerCase()]);
    const u=q.rows[0];
    if(u&&(p.data.purpose==='RESET'||!u.email_verified_at)){
      try{await sendAccountLink(pool,u.id,u.email,p.data.purpose);}catch{console.error('Account email delivery failed');}
    }
    return res.json({message:'If the account exists, an email will be sent.'});
  }));
  r.post('/complete',distributedAuthLimit,wrap(async(req,res)=>{
    const p=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),purpose:z.enum(['VERIFY','RESET']),password:z.string().min(10).max(72).refine(v=>Buffer.byteLength(v,'utf8')<=72).optional()}).safeParse(req.body);
    if(!p.success||(p.data.purpose==='RESET'&&!p.data.password))return res.status(400).json({error:'Invalid request'});
    const password=p.data.purpose==='RESET'?await bcrypt.hash(p.data.password!,12):null;
    const c=await pool.connect();
    try{
      await c.query('BEGIN');
      const q=await c.query('DELETE FROM auth_tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>now() RETURNING user_id',[hash(p.data.token),p.data.purpose]);
      if(!q.rowCount){await c.query('ROLLBACK');return res.status(400).json({error:'Link expired or already used'});}
      if(password)await c.query('UPDATE users SET password_hash=$2,token_version=token_version+1 WHERE id=$1',[q.rows[0].user_id,password]);
      else await c.query('UPDATE users SET email_verified_at=now() WHERE id=$1',[q.rows[0].user_id]);
      await c.query('DELETE FROM auth_tokens WHERE user_id=$1 AND purpose=$2',[q.rows[0].user_id,p.data.purpose]);
      await c.query('COMMIT');return res.json({ok:true});
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }));
  return r;
}
