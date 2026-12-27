import React from 'react';
export const policyLinks:Record<string,string>={about:'About Us',contact:'Contact Us',privacy:'Privacy Policy',terms:'Terms and Conditions',refunds:'Cancellation and Refund Policy',delivery:'Shipping and Delivery Policy',cookies:'Cookie Policy',grievance:'Grievance Redressal',faq:'Frequently Asked Questions',support:'Help and Support',deletion:'Account and Data Deletion',security:'Payment and Security Policy'};
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function PolicyPage({api,policy}:{api:Api;policy:string}){
  const [data,setData]=React.useState<any>(null),[error,setError]=React.useState('');
  React.useEffect(()=>{void api('/api/public/policies').then(setData).catch(()=>setError('This page is awaiting publication.'));},[api]);
  const page=data?.pages?.[policy];
  return <main className="portal-page"><a className="outline" href="/">← Tomato Live</a>
    <section className="workflow-card"><div className="eyebrow">TOMATO LIVE</div><h1>{policyLinks[policy]}</h1>
      {error?<p role="status">{error}</p>:!data?<p>Loading…</p>:page?<><p>Last Updated · {data.lastUpdated}</p>
        <p>{page.body}</p><p>{data.legalName} · {data.businessAddress}</p></>:<p>Page unavailable.</p>}
    </section></main>;
}
