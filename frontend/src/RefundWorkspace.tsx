import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function RefundWorkspace({api}:{api:Api}){
  const [rows,setRows]=React.useState<any[]>([]),[error,setError]=React.useState(''),[ids,setIds]=React.useState<Record<string,string>>({});
  const load=React.useCallback(()=>{void api('/api/admin/refunds').then(setRows).catch(e=>setError(e.message));},[api]);
  React.useEffect(load,[load]);
  async function act(id:string,check=false){
    if(!check&&!window.confirm('Issue a full refund through Razorpay for this order?'))return;
    setError('');try{
      await api('/api/admin/refunds/'+id+(check?'/check':'/process'),{method:'POST',body:JSON.stringify(check?{refundId:ids[id]}:{})});load();
    }catch(e){setError(e instanceof Error?e.message:'Refund request failed');load();}
  }
  return <div><h3>Refund requests</h3><p>Cancelled paid orders require review. Verify payment details before issuing a refund.</p>
    {error&&<p role="status" className="workflow-error">{error}</p>}
    {!rows.length&&<p>No refund requests.</p>}
    {rows.map(r=><article className="workflow-card" key={r.order_id}><b>#{r.order_id.slice(0,8)} · {r.status}</b>
      <p>₹{(Number(r.amount_cents)/100).toFixed(2)}</p>
      {r.status==='PENDING_REVIEW'&&<button className="primary" onClick={()=>void act(r.order_id)}>Issue refund</button>}
      {r.status==='PROCESSING'&&<><label>Razorpay refund ID<input value={ids[r.order_id]||r.provider_refund_id||''} onChange={e=>setIds(old=>({...old,[r.order_id]:e.target.value}))}/></label>
        <button className="outline" onClick={()=>void act(r.order_id,true)}>Verify refund</button></>}
    </article>)}
  </div>;
}
