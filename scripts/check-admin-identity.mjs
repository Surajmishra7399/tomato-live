import {Pool} from 'pg';
const p=new Pool({connectionString:process.env.DATABASE_URL,max:1});
try{const r=await p.query('SELECT role,email_verified_at IS NOT NULL AS verified FROM users WHERE email=$1',[process.env.ADMIN_EMAIL]);console.log(JSON.stringify(r.rows));}finally{await p.end();}
