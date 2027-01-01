import { OperationsTools, LaunchReadiness } from './OperationsTools';
import React from 'react';
import { ForecastPanel, OrderPrediction } from './PredictionPanels';
import { LiveMap } from './LiveMap';
import { RefundWorkspace } from './RefundWorkspace';
import { LaunchPlan } from './LaunchPlan';

type Api=(path:string,options?:RequestInit)=>Promise<any>;
const patch=(body:unknown)=>({method:'PATCH',body:JSON.stringify(body)});
const post=(body:unknown)=>({method:'POST',body:JSON.stringify(body)});
export function OperationsWorkspace({api}:{api:Api}) {
  const [data,setData]=React.useState<any>(null),[error,setError]=React.useState(''),[busy,setBusy]=React.useState(false);
  const [tab,setTab]=React.useState('Overview'),[customer,setCustomer]=React.useState<any>(null);
  const [orderId,setOrderId]=React.useState(''),[amount,setAmount]=React.useState('');
  const refresh=React.useCallback(async()=>{try{setData(await api('/api/admin/overview'));}catch(e){setError(e instanceof Error?e.message:'Request failed');}},[api]);
  React.useEffect(()=>{void refresh();const timer=window.setInterval(()=>void refresh(),10000);return ()=>clearInterval(timer);},[refresh]);
  async function action(path:string,options:RequestInit) {
    setBusy(true);setError('');
    try {await api(path,options);await refresh();}catch(e){setError(e instanceof Error?e.message:'Request failed');}
    finally{setBusy(false);}
  }
  async function customerOrders(id:string) {
    try{setCustomer(await api('/api/admin/customers/'+id+'/orders'));}catch(e){setError(e instanceof Error?e.message:'Request failed');}
  }
  return <section className="workflow">
    <div className="eyebrow">OPERATIONS CONTROL CENTER</div><h2>Platform management</h2>
    <div className="workflow-actions">{['Overview','Orders','Riders','Restaurants','Customers','Refunds','Coupons','Support','Partners','Audit'].map(t=><button key={t} className={tab===t?'primary':'outline'} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {tab==='Refunds'&&<RefundWorkspace api={api}/>}
    {(tab==='Coupons'||tab==='Support'||tab==='Partners'||tab==='Audit')&&<OperationsTools key={tab} api={api} kind={tab}/>}
    {error&&<p className="workflow-error" role="status">{error}</p>}
    {!data?<p>Loading operations…</p>:<>
      {tab==='Overview'&&<><LaunchReadiness api={api}/><LaunchPlan api={api}/><div className="stats">
        {[[data.summary.total_orders,'TOTAL ORDERS'],[data.summary.active_orders,'ACTIVE'],[data.summary.completed_orders,'DELIVERED'],
          [data.summary.cancelled_orders,'CANCELLED'],['₹'+(Number(data.summary.revenue_cents)/100).toFixed(2),'DELIVERED SALES'],
          [data.summary.online_riders,'ONLINE RIDERS'],[data.summary.offline_riders,'OFFLINE RIDERS'],[data.summary.open_restaurants,'OPEN KITCHENS'],
          [data.summary.average_minutes==null?'—':Number(data.summary.average_minutes).toFixed(1)+' min','AVG DELIVERY'],
          [data.summary.closed_offers?Math.round(100*data.summary.accepted_offers/data.summary.closed_offers)+'%':'—','OFFER ACCEPTANCE']]
          .map(([v,l])=><div key={l}><b>{v}</b><small>{l}</small></div>)}</div><ForecastPanel api={api}/></>}
      {tab==='Orders'&&<><h3>Recent orders</h3>{data.orders.map((o:any)=><article className="workflow-card" key={o.id}>
        <b>#{o.id.slice(0,8)} · {o.restaurant} · {o.status}</b><p>₹{(o.total_cents/100).toFixed(2)}</p>
        <OrderPrediction api={api} id={o.id}/>
        {['PLACED','ACCEPTED','PREPARING','READY','ASSIGNED'].includes(o.status)&&<button className="outline" disabled={busy} onClick={()=>void action('/api/orders/'+o.id+'/status',post({status:'CANCELLED'}))}>Cancel order</button>}
      </article>)}</>}
      {tab==='Riders'&&<><h3>Live rider locations</h3>
        <LiveMap points={data.riders.filter((r:any)=>r.online&&r.latitude!=null&&r.longitude!=null)
          .map((r:any)=>({latitude:r.latitude,longitude:r.longitude,label:r.email+' · '+r.active+' active'}))}/>
        <h3>Rider capacity and workload</h3>{data.riders.map((r:any)=><div className="workflow-card" key={r.id}>
        <b>{r.email}</b><p>{r.online?'Online':'Offline'} · {r.active} active</p>
        <label>Capacity <select value={r.capacity} disabled={busy} onChange={e=>void action('/api/admin/riders/'+r.id,patch({capacity:Number(e.target.value)}))}>
          {[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label></div>)}
        <form className="workflow-form" onSubmit={e=>{e.preventDefault();void action('/api/admin/earnings',post({orderId,amountCents:Math.round(Number(amount)*100)}));}}>
          <h3>Record delivery earnings</h3><p>Records an earned amount for a completed order. This does not transfer funds.</p>
          <label>Order ID<input required value={orderId} onChange={e=>setOrderId(e.target.value)}/></label>
          <label>Amount (₹)<input required type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
          <button className="primary" disabled={busy}>Record earnings</button></form></>}
      {tab==='Restaurants'&&<><h3>Restaurants</h3>{data.restaurants.map((r:any)=><div className="workflow-card" key={r.id}>
        <b>{r.name}</b><p>{r.is_open?'Open':'Closed'}</p><button className="outline" disabled={busy} onClick={()=>void action('/api/admin/restaurants/'+r.id,patch({open:!r.is_open}))}>{r.is_open?'Close':'Open'}</button>
      </div>)}</>}
      {tab==='Customers'&&<><h3>Customer accounts</h3>{data.customers.map((c:any)=><div className="workflow-card" key={c.id}>
        <b>{c.email}</b><p>{c.orders} orders</p><button className="outline" onClick={()=>void customerOrders(c.id)}>View orders</button></div>)}
        {customer&&<><h3>Customer order history</h3>{customer.orders.map((o:any)=><div className="order-row" key={o.id}><span>#{o.id.slice(0,8)}</span><b>{o.status}</b></div>)}</>}</>}
    </>}
  </section>;
}
