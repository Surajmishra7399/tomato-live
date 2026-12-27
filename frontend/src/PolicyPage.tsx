import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
const labels:Record<string,string>={privacy:'Privacy policy',terms:'Terms of service',refunds:'Cancellation and refund policy'};
export function PolicyPage({api,policy}:{api:Api;policy:string}){
  const [data,setData]=React.useState<any>(null),[error,setError]=React.useState('');
  React.useEffect(()=>{void api('/api/public/policies').then(setData).catch(e=>setError(e.message));},[api]);
  return <main className="portal-page"><a className="outline" href="/">← Tomato Live</a>
    <section className="workflow-card"><h1>{labels[policy]}</h1>
      {error?<p role="status">{error}</p>:!data?<p>Loading policy…</p>:<>
        <p>{data.legalName} · Effective {data.effectiveDate}</p><p>{data[policy]}</p>
        <p>{data.businessAddress}</p><p>Support {data.supportEmail}</p><p>Grievance contact {data.grievanceContact}</p>
      </>}</section>
  </main>;
}
