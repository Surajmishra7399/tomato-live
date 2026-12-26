import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
const post={method:'POST',body:'{}'};
export function PaymentPanel({api,id,autoStart=false}:{api:Api;id:string;autoStart?:boolean}) {
  const [link,setLink]=React.useState(''),[status,setStatus]=React.useState(''),[error,setError]=React.useState(''),[busy,setBusy]=React.useState(false);
  const started=React.useRef(false);
  const confirm=React.useCallback(async()=>{
    try {const r=await api('/api/payments/orders/'+id+'/confirm',post);setStatus(r.status);if(r.payment_url)setLink(r.payment_url);}
    catch(e){setError(e instanceof Error?e.message:'Payment status unavailable');}
  },[api,id]);
  React.useEffect(()=>{void confirm();},[confirm]);
  React.useEffect(()=>{
    if(status!=='PENDING')return;
    const timer=window.setInterval(()=>void confirm(),5000);return ()=>clearInterval(timer);
  },[status,confirm]);
  const start=React.useCallback(async()=>{
    setBusy(true);setError('');
    try {const r=await api('/api/payments/orders/'+id+'/link',post);setStatus(r.status);if(r.payment_url)setLink(r.payment_url);}
    catch(e){setError(e instanceof Error?e.message:'Payment could not be started');}finally{setBusy(false);}
  },[api,id]);
  React.useEffect(()=>{
    if(autoStart&&status==='NOT_STARTED'&&!started.current){started.current=true;void start();}
  },[autoStart,status,start]);
  return <div className="workflow-card" id="payment-panel" aria-live="polite">
    <b>Payment {status&&'· '+status.replace(/_/g,' ')}</b>
    {error&&<p className="workflow-error">{error}</p>}
    {status==='PAID'?<p>Payment confirmed.</p>:['NOT_STARTED','EXPIRED','CANCELLED'].includes(status)?
      <button className="primary" disabled={busy} onClick={()=>void start()}>{busy?'Preparing payment…':status==='NOT_STARTED'?'Continue to payment':'Retry payment'}</button>:
      status==='PENDING'&&link?<div className="workflow-actions"><a className="primary" href={link} target="_blank" rel="noreferrer">Pay on Razorpay ↗</a>
        <button className="outline" onClick={()=>void confirm()}>Check payment</button></div>:null}
  </div>;
}
