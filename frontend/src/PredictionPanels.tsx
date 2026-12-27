import React from 'react';
import { LiveMap } from './LiveMap';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
const time=(v:string)=>new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',weekday:'short',hour:'numeric'});
export function ForecastPanel({api,restaurantId}:{api:Api;restaurantId?:string}) {
  const [data,setData]=React.useState<any>(null),[error,setError]=React.useState('');
  const [readiness,setReadiness]=React.useState<any>(null);
  const [operations,setOperations]=React.useState<any>(null),[evaluation,setEvaluation]=React.useState<any>(null);
  React.useEffect(()=>{
    let active=true;
    const path=restaurantId?'/api/ai/restaurants/'+restaurantId+'/insights':'/api/ai/admin/demand-forecast';
    void api(path).then(r=>{if(active)setData(restaurantId?r.demand:r);}).catch(e=>{if(active)setError(e.message);});
    if(!restaurantId) {
      void api('/api/ai/admin/readiness').then(r=>{if(active)setReadiness(r);}).catch(e=>{if(active)setError(e.message);});
      void api('/api/ai/admin/operations-insights').then(r=>{if(active)setOperations(r);}).catch(e=>{if(active)setError(e.message);});
      void api('/api/ai/admin/evaluation').then(r=>{if(active)setEvaluation(r);}).catch(e=>{if(active)setError(e.message);});
    }
    return ()=>{active=false;};
  },[api,restaurantId]);
  const max=Math.max(1,...(data?.forecast||[]).map((p:any)=>p.orders));
  return <section className="workflow prediction-panel">
    <div className="eyebrow">PREDICTIVE INTELLIGENCE</div><h2>Demand forecast</h2>
    {error&&<p className="workflow-error">{error}</p>}
    {!data?<p>Loading forecast…</p>:!data.forecast.length?<p>Insufficient order history for a forecast.</p>:<>
      <p>Next 24 hours · {data.method.replaceAll('-',' ')}</p>
      <div className="forecast-bars" aria-label="Hourly forecast">{data.forecast.map((p:any)=><div key={p.at} title={time(p.at)+' · '+p.orders+' estimated orders'}
        style={{height:Math.max(3,100*p.orders/max)+'%'}}><span>{p.orders}</span></div>)}</div>
      <small>{time(data.forecast[0].at)} – {time(data.forecast.at(-1).at)} · India time</small>
    </>}
    {operations&&<><h3>Observed demand areas</h3><p>{operations.window}</p>
      <LiveMap points={operations.zones.map((z:any)=>({latitude:z.latitude,longitude:z.longitude,weight:z.orders,label:z.orders+' observed orders'}))}/>
      {operations.zones.map((z:any)=><div className="order-row" key={z.latitude+','+z.longitude}><span>{z.latitude}, {z.longitude}</span><b>{z.orders} orders</b></div>)}
      <h3>Delivery duration categories</h3><p>{operations.classifications}</p>
      {operations.delays.map((d:any)=><div className="order-row" key={d.category}><span>{d.category}</span><b>{d.orders}</b></div>)}</>}
    {readiness&&<div className="workflow-card"><h3>AI and model readiness</h3>
      <p>Provider configuration: {readiness.providerConfigured?'Configured · inference requires verification':'Pending'}</p>
      {!readiness.providerConfigured&&<p>Configure a supported AI provider in Vercel. Neon inference requires an eligible plan and credits.</p>}
      <p>Connected kitchens: {readiness.owned_kitchens} · Delivered orders: {readiness.delivered} · Prediction snapshots: {readiness.snapshots}</p>
      <p>Trained models: {Object.entries(readiness.trained).filter(([,v])=>v).map(([k])=>k).join(', ')||'None yet'}</p>
      <small>Training requires sufficient historical orders. Evaluation below uses recorded predictions and outcomes.</small>
    </div>}
    {evaluation&&<><h3>Prediction evaluation</h3>
      {!evaluation.observed.length?<p>No completed prediction observations yet.</p>:evaluation.observed.map((r:any)=><div className="order-row" key={r.kind+r.model_version}>
        <span>{r.kind} · {r.model_version} · n={r.samples}</span><b>MAE {Number(r.mae).toFixed(2)} · RMSE {Number(r.rmse).toFixed(2)}</b></div>)}
      <details><summary>Training evaluation metrics</summary><pre>{JSON.stringify(evaluation.artifact||'No trained model available',null,2)}</pre></details></>}
  </section>;
}
export function OrderPrediction({api,id}:{api:Api;id:string}) {
  const [data,setData]=React.useState<any>(null),[error,setError]=React.useState('');
  return <details className="prediction-detail" onToggle={e=>{
    if(e.currentTarget.open&&!data)void Promise.all([api('/api/ai/orders/'+id+'/eta'),api('/api/ai/orders/'+id+'/delay-risk')])
      .then(([eta,delay])=>setData({eta,delay})).catch(e=>setError(e.message));
  }}><summary>Prediction details</summary>
    {error&&<p>{error}</p>}{data&&<p>Estimated total {data.eta.predicted_eta_minutes} min · {data.eta.method} ·
      {' '}Delay risk {data.delay.risk.toLowerCase()} ({data.delay.method})</p>}
  </details>;
}
