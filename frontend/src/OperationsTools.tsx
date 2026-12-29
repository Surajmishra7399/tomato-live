import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function OperationsTools({api,kind}:{api:Api;kind:'Coupons'|'Support'|'Partners'|'Audit'}){
  const [rows,setRows]=React.useState<any[]>([]),[error,setError]=React.useState('');
  const [code,setCode]=React.useState(''),[percent,setPercent]=React.useState('10'),[minimum,setMinimum]=React.useState('0');
  const [reply,setReply]=React.useState<Record<string,string>>({});
  const [checks,setChecks]=React.useState<Record<string,Record<string,boolean>>>({});
  const refresh=React.useCallback(async()=>{setRows(await api('/api/admin/'+(kind.toLowerCase())));},[api,kind]);
  React.useEffect(()=>{void refresh().catch(e=>setError(e.message));},[refresh]);
  async function saveCoupon(e:React.FormEvent){e.preventDefault();setError('');
    try{await api('/api/admin/coupons/'+encodeURIComponent(code.toUpperCase()),{method:'PUT',
      body:JSON.stringify({percent:Number(percent),minimum:Number(minimum),active:true,expiresAt:null})});setCode('');await refresh();}
    catch(e){setError(e instanceof Error?e.message:'Could not save coupon');}}
  async function updateCoupon(c:any){try{await api('/api/admin/coupons/'+c.code,{method:'PUT',body:JSON.stringify({
    percent:Number(c.discount_bps)/100,minimum:Number(c.minimum_cents)/100,active:!c.active,expiresAt:c.expires_at})});await refresh();}
    catch(e){setError(e instanceof Error?e.message:'Update failed');}}
  async function answer(id:string){try{await api('/api/admin/support/'+id,{method:'PATCH',body:JSON.stringify({reply:reply[id],status:'RESOLVED'})});await refresh();}
    catch(e){setError(e instanceof Error?e.message:'Reply failed');}}
  async function reviewPartner(id:string,status:string){
    if(!reply[id]||reply[id].trim().length<3){setError('Enter a review reason.');return;}
    const reviewed=checks[id]||{};
    if(status==='APPROVED'&&(!reviewed.identity||!reviewed.eligibility||!reviewed.contact)){setError('Complete all verification checks before approving.');return;}
    try{await api('/api/admin/partners/'+id,{method:'PATCH',body:JSON.stringify({status,reason:reply[id],
      ...(status==='APPROVED'?{checks:{identity:true,eligibility:true,contact:true}}:{})})});setError('');await refresh();}
    catch(e){setError(e instanceof Error?e.message:'Review failed');}
  }
  if(kind==='Partners')return <section className="workflow-card"><h3>Partner approvals</h3>
    <p>Verify identity and business documents through your secure offline process before approving.</p>
    {error&&<p role="status">{error}</p>}{rows.length?rows.map(r=><article className="workflow-card" key={r.id}>
      <b>{r.email} · {r.role} · {r.status}</b><p>{r.reason}</p>
      {r.status==='PENDING'&&<fieldset className="partner-checklist"><legend>Verification checklist</legend>
        {([['identity','Identity checked'],['eligibility',r.role==='RIDER'?'Delivery eligibility checked':'Kitchen and business eligibility checked'],['contact','Contact details confirmed']] as const).map(([key,label])=>
          <label className="workflow-check" key={key}><input type="checkbox" checked={Boolean(checks[r.id]?.[key])}
            onChange={e=>setChecks(old=>({...old,[r.id]:{...old[r.id],[key]:e.target.checked}}))}/> {label}</label>)}
        <small>Review evidence through your secure process. Do not enter document numbers here.</small>
      </fieldset>}
      <label>Review reason<input value={reply[r.id]||''} maxLength={500} onChange={e=>setReply({...reply,[r.id]:e.target.value})}/></label>
      <div className="workflow-actions">{['APPROVED','REJECTED','PENDING'].map(s=><button className="outline" key={s} onClick={()=>void reviewPartner(r.id,s)}>{s}</button>)}</div>
    </article>):<p>No partner registrations yet.</p>}</section>;
  if(kind==='Audit')return <section className="workflow-card"><h3>Audit events</h3>
    {error&&<p role="status">{error}</p>}{rows.map((r,i)=><p key={i}>{r.action} · {r.subject_id} · {new Date(r.created_at).toLocaleString()}</p>)}</section>;
  return <section className="workflow-card"><h3>{kind}</h3>{error&&<p role="status">{error}</p>}
    {kind==='Coupons'?<><form className="workflow-form" onSubmit={e=>void saveCoupon(e)}>
      <label>Code<input required pattern="[A-Za-z0-9_-]{3,40}" value={code} onChange={e=>setCode(e.target.value.toUpperCase())}/></label>
      <label>Discount %<input required type="number" min="1" max="100" value={percent} onChange={e=>setPercent(e.target.value)}/></label>
      <label>Minimum order ₹<input required type="number" min="0" value={minimum} onChange={e=>setMinimum(e.target.value)}/></label>
      <button className="primary">Save active coupon</button></form>
      {rows.map(c=><p key={c.code}>{c.code} · {Number(c.discount_bps)/100}% · {c.active?'Active':'Inactive'} <button className="outline" onClick={()=>void updateCoupon(c)}>{c.active?'Disable':'Enable'}</button></p>)}</>:
      rows.length?rows.map(t=><article className="workflow-card" key={t.id}><b>{t.status}</b><p>{t.message}</p>
        {t.order_id&&<small>Order {t.order_id}</small>}{t.reply&&<p>{t.reply}</p>}
        {t.status==='OPEN'&&<form className="workflow-form" onSubmit={e=>{e.preventDefault();void answer(t.id);}}>
          <label>Reply<input required maxLength={2000} value={reply[t.id]||''} onChange={e=>setReply({...reply,[t.id]:e.target.value})}/></label>
          <button className="primary">Reply and resolve</button></form>}</article>):<p>No support requests.</p>}
  </section>;
}

export function LaunchReadiness({api}:{api:Api}){
  const [data,setData]=React.useState<any>(null),[error,setError]=React.useState('');
  const refresh=React.useCallback(()=>{void api('/api/admin/launch-readiness').then(setData).catch(e=>setError(e.message));},[api]);
  React.useEffect(refresh,[refresh]);
  const checks=data?[
    ['Database reachable',data.database],['Redis reachable',data.redisAvailable],
    ['Continuous worker heartbeat',data.workerHeartbeat],['Payment keys configured',data.paymentKeysConfigured],
    ['Webhook secret configured',data.webhookConfigured],['Email provider configured',data.emailConfigured],
    ['Public email verification enforced',data.emailVerificationRequired&&!data.testEmailSender],
    ['Approved open kitchen',data.open_kitchens>0],['Approved rider',data.approved_riders>0]
  ]:[];
  return <section className="workflow-card"><h3>Launch readiness</h3>
    <button className="outline" onClick={refresh}>Refresh checks</button>
    {error&&<p role="status">{error}</p>}{!data?<p>Loading checks…</p>:checks.map(([label,ok])=><div className="order-row" key={String(label)}>
      <span>{label}</span><b>{ok?'Configured':'Pending'}</b></div>)}
    {data?.testEmailSender&&<p>Resend test sender is active. Verify a sending domain and test delivery before enforcing email verification.</p>}
    {data&&!data.workerHeartbeat&&<p>Start the dispatch worker on a continuously running host and check its heartbeat.</p>}
    {data&&data.approved_riders===0&&<p>Invite real riders to register, then review them in Partners.</p>}
    {data&&data.open_kitchens===0&&<p>Restaurant partners need approval, a kitchen profile and an open menu.</p>}
    <p>Configuration checks do not replace a real payment and delivery test.</p>
  </section>;
}
