const r=await fetch('https://tomato-live-ten.vercel.app/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})});
const j=await r.json();console.log('Administrator sign-in HTTP',r.status,'Role verified:',j.user?.role==='ADMIN','Session issued:',Boolean(j.token));
