import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function AIWorkspace({api,role,onAdd,orderId}:{api:Api;role:string;onAdd?:(food:any)=>void;orderId?:string}) {
  const [available,setAvailable]=React.useState<boolean|null>(null),[question,setQuestion]=React.useState('');
  const [answer,setAnswer]=React.useState(''),[items,setItems]=React.useState<any[]>([]);
  const [error,setError]=React.useState(''),[busy,setBusy]=React.useState(false);
  React.useEffect(()=>{void api('/api/ai/config').then(r=>setAvailable(r.available)).catch(()=>setAvailable(false));},[api]);
  async function ask(e:React.FormEvent) {
    e.preventDefault();setBusy(true);setError('');
    try {
      const result=await api(orderId?'/api/support/ask':'/api/ai/assistant',
        {method:'POST',body:JSON.stringify({question,...(orderId?{orderId}:{})})});
      setAnswer(result.answer);setItems(result.items||[]);
    }catch(e){setError(e instanceof Error?e.message:'Request failed');}finally{setBusy(false);}
  }
  async function recommend() {
    setBusy(true);setError('');
    try {const r=await api('/api/ai/recommendations',{method:'POST',body:'{}'});setItems(r.items);setAnswer('Catalog picks ranked using your interactions, past orders and sales.');}
    catch(e){setError(e instanceof Error?e.message:'Request failed');}finally{setBusy(false);}
  }
  return <section className="workflow ai-workspace assistant-panel">
    <div className="assistant-heading"><span className="assistant-icon" aria-hidden="true">✦</span><div>
    <div className="eyebrow">{orderId?'ORDER SUPPORT':'YOUR FOOD GUIDE'}</div>
    <h2>{orderId?'Ask about this order':role==='CUSTOMER'?'Food assistant':'Workspace copilot'}</h2></div></div>
    {available===false&&<p className="assistant-description">{orderId?'Get answers from your recorded order details.':role==='CUSTOMER'?'Explore recommendations based on the available catalog.':'The AI assistant is currently offline.'}</p>}
    {(available||orderId)&&<form className="workflow-form" onSubmit={e=>void ask(e)}>
      <label>Your question<input required maxLength={1000} value={question} onChange={e=>setQuestion(e.target.value)}
        placeholder={orderId?'Where is my order?':role==='CUSTOMER'?'Find spicy food under ₹200':'Ask about your workspace'}/></label>
      <button className="primary" disabled={busy}>Ask</button>
    </form>}
    {role==='CUSTOMER'&&!orderId&&<button className="assistant-action" disabled={busy} onClick={()=>void recommend()}>{busy?'Finding picks…':'Explore personalized picks →'}</button>}
    {error&&<p className="workflow-error" role="status">{error}</p>}
    {answer&&<p role="status">{answer}</p>}
    {!!items.length&&<div className="workflow-actions">{items.map(f=><article className="workflow-card" key={f.id}>
      {f.image_url&&<img src={f.image_url} alt="" loading="lazy"/>}<b>{f.name}</b><p>{f.restaurant} · ₹{Number(f.price).toFixed(0)}</p>
      {onAdd&&f.orderable!==false&&<button className="outline" onClick={()=>onAdd(f)}>Add to bag</button>}
    </article>)}</div>}
  </section>;
}
