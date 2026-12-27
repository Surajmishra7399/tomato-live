import {Pool} from 'pg';
const p=new Pool({connectionString:process.env.DATABASE_URL,max:1});
try{
 const r=await p.query(`SELECT (SELECT count(*)::int FROM users WHERE role='ADMIN') admins,
 (SELECT count(*)::int FROM users WHERE email=$1) matching_email,
 (SELECT count(*)::int FROM partner_approvals WHERE status='APPROVED') approved_partners,
 (SELECT count(*)::int FROM orders WHERE status='DELIVERED') delivered`,[process.env.ADMIN_EMAIL||'']);
 console.log(JSON.stringify(r.rows[0]));
 console.log(JSON.stringify(Object.fromEntries(['RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET','RESEND_API_KEY','AUTH_EMAIL_FROM','APP_ORIGIN','REDIS_URL'].map(k=>[k,Boolean(process.env[k])]))));
}finally{await p.end();}
