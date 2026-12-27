const base=process.env.NEON_AI_GATEWAY_BASE_URL?.replace(/\/$/,'');
if(!base||!process.env.NEON_AI_GATEWAY_TOKEN)throw Error('Gateway unavailable');
const r=await fetch(base+'/v1/models',{headers:{Authorization:'Bearer '+process.env.NEON_AI_GATEWAY_TOKEN},signal:AbortSignal.timeout(15000)});
const j=await r.json();
console.log('Catalog HTTP',r.status,'Default model available:',(j.data||[]).some(x=>x.id==='gpt-oss-20b'));
