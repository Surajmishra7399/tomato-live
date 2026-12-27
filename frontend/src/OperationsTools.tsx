import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function OperationsTools({api,kind}:{api:Api;kind:'Coupons'|'Support'}){
  const [rows,setRows]=React.useState<any[]>([]),[error,setError]=React.useState('');
  const [code,setCode]=React.useState(''),[percent,setPercent]=React.useState('10'),[minimum,setMinimum]=React.useState('0');
  const [reply,setReply]=React.useState<Record<string,string>>({});
  const refresh=React.useCallback(async()=>{setRows(await api('/api/admin/'+(kind==='Coupons'?'coupons':'support')));},[api,kind]);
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
