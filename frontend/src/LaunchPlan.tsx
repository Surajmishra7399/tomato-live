import React from 'react';

type Api=(path:string,options?:RequestInit)=>Promise<any>;
const steps=[
  {key:'registration',title:'Business registration',fields:[['status','Registration status'],['jurisdiction','Registration jurisdiction']]},
  {key:'business',title:'Verified business details',fields:[['legalName','Legal business name'],['businessAddress','Verified business address']]},
  {key:'payments',title:'Payment provider',fields:[['provider','Provider name'],['activationStatus','Merchant activation status']]},
  {key:'email',title:'Email sending',fields:[['sendingDomain','Sending domain'],['verificationStatus','Domain verification status']]},
  {key:'restaurants',title:'Restaurant onboarding',fields:[['partnerNames','Partner names'],['onboardingStatus','Onboarding status']]},
  {key:'riders',title:'Rider onboarding',fields:[['onboardingStatus','Onboarding status'],['verificationProcess','Verification process']]},
  {key:'delivery',title:'Delivery coverage',fields:[['areas','Approved delivery areas'],['feeRules','Delivery fee rules']]},
  {key:'menu',title:'Menus and photos',fields:[['catalogStatus','Menu and price status'],['photoRights','Photo permissions status']]},
  {key:'policies',title:'Policy review',fields:[['reviewStatus','Cancellation and refund review status'],['reviewDate','Review date']]},
  {key:'budget',title:'Hosting and services budget',fields:[['monthlyBudget','Monthly budget'],['currency','Currency']]},
];
type Entry={step:string;state:'pending'|'in_progress'|'recorded';values:Record<string,string>;updatedAt?:string};
export function LaunchPlan({api}:{api:Api}){
  const [entries,setEntries]=React.useState<Record<string,Entry>>({});
  const [active,setActive]=React.useState('registration');
  const [error,setError]=React.useState(''),[saving,setSaving]=React.useState(false),[loaded,setLoaded]=React.useState(false);
  React.useEffect(()=>{void api('/api/admin/launch-plan').then((rows:Entry[])=>{
    setEntries(Object.fromEntries(rows.map(r=>[r.step,r])));setLoaded(true);
  }).catch(e=>setError(e.message));},[api]);
  function edit(key:string,field:string,value:string){
    setEntries(old=>({...old,[key]:{...old[key],step:key,state:'in_progress',
      values:{...old[key]?.values,[field]:value}}}));
  }
  async function save(key:string,recorded:boolean){
    setSaving(true);setError('');
    try{
      const entry=entries[key]||{step:key,values:{}};
      const result=await api('/api/admin/launch-plan',{method:'PUT',body:JSON.stringify({
        step:key,state:recorded?'recorded':'in_progress',values:entry.values})});
      setEntries(old=>({...old,[key]:result}));
      if(recorded){const i=steps.findIndex(s=>s.key===key);setActive(steps[i+1]?.key||'');}
    }catch(e){setError(e instanceof Error?e.message:'Could not save');}finally{setSaving(false);}
  }
  return <section className="workflow-card launch-plan"><h3>Launch information plan</h3>
    <p>Record the ten launch items in order. These notes are private to administrators and do not activate services or verify partners.</p>
    <p><b>{steps.filter(s=>entries[s.key]?.state==='recorded').length} of 10 recorded</b></p>
    <small>Do not enter passwords, API keys, identity numbers or bank details.</small>
    {error&&<p role="alert">{error}</p>}
    {!loaded?<p>Loading launch plan…</p>:steps.map((s,i)=><article className="workflow-card" key={s.key}>
      <button className="outline" aria-expanded={active===s.key} onClick={()=>setActive(active===s.key?'':s.key)}>
        {i+1}. {s.title} · {entries[s.key]?.state==='recorded'?'Recorded':entries[s.key]?'In progress':'Pending'}
      </button>
      {active===s.key&&<form className="workflow-form" onSubmit={e=>{e.preventDefault();void save(s.key,true);}}>
        {s.fields.map(([field,label])=><label key={field}>{label}
          <input required maxLength={1000} value={entries[s.key]?.values[field]||''}
            onChange={e=>edit(s.key,field,e.target.value)}/></label>)}
        <div className="workflow-actions"><button className="primary" disabled={saving}>Record and continue</button>
          <button type="button" className="outline" disabled={saving} onClick={()=>void save(s.key,false)}>Save draft</button></div>
      </form>}
    </article>)}
  </section>;
}
