const base='https://tomato-live-ten.vercel.app';
if(!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD)throw new Error('Local administrator credentials required');
const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})});
const session=await login.json();
if(!login.ok||!session.token||session.user?.role!=='ADMIN')throw new Error('Administrator sign-in failed');
const response=await fetch(base+'/api/admin/launch-readiness',{headers:{Authorization:'Bearer '+session.token}});
if(!response.ok)throw new Error('Readiness endpoint unavailable');
console.log(JSON.stringify(await response.json(),null,2));
