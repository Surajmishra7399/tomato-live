import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function ThemeSwitch(){
  const [dark,setDark]=React.useState(()=>localStorage.getItem('tomato-theme')==='dark');
  React.useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light';localStorage.setItem('tomato-theme',dark?'dark':'light');},[dark]);
  return <button className="outline theme-switch" aria-label={dark?'Use light mode':'Use dark mode'} onClick={()=>setDark(!dark)}>{dark?'☀':'☾'}</button>;
}
export function OrderAlerts({api,enabled,onOrders}:{api:Api;enabled:boolean;onOrders:()=>void}){
  const previous=React.useRef<Map<string,string>|null>(null);
  const [alerts,setAlerts]=React.useState<string[]>([]),[open,setOpen]=React.useState(false);
  React.useEffect(()=>{
    if(!enabled){previous.current=null;setAlerts([]);setOpen(false);return;}
    let active=true;
    const poll=async()=>{try{
      const r=await api('/api/orders/mine');if(!active)return;
      const next=new Map<string,string>((r.orders||[]).map((o:any)=>[o.id,o.status]));
      if(previous.current){const changes:string[]=[];
        next.forEach((status,id)=>{if(previous.current!.get(id)!==status)changes.push('#'+id.slice(0,8).toUpperCase()+' · '+status.replace(/_/g,' ').toLowerCase());});
        if(changes.length)setAlerts(old=>[...changes,...old].slice(0,20));
      }previous.current=next;
    }catch{}};
    void poll();const timer=setInterval(()=>void poll(),15000);
    return()=>{active=false;clearInterval(timer);};
  },[api,enabled]);
  if(!enabled)return null;
  return <div className="order-alerts"><button className="outline" onClick={()=>setOpen(!open)} aria-expanded={open}>Updates{alerts.length?' · '+alerts.length:''}</button>
    {open&&<div className="alerts-popover"><b>Order updates</b>{alerts.length?alerts.map((a,i)=><p key={i}>{a}</p>):<p>No new updates in this session.</p>}
      <button className="outline" onClick={()=>{setOpen(false);setAlerts([]);onOrders();}}>View orders</button></div>}</div>;
}
export function Offers({api,onCoupon}:{api:Api;onCoupon:(s:string)=>void}){
  const [offers,setOffers]=React.useState<any[]>([]);
  React.useEffect(()=>{let active=true;void api('/api/catalog/offers').then(r=>{if(active)setOffers(r)}).catch(()=>{});return()=>{active=false};},[api]);
  if(!offers.length)return null;
  return <section className="available-offers"><h3>Available offers</h3>{offers.map(o=><button className="outline" key={o.code} onClick={()=>onCoupon(o.code)}>
    {o.code} · {Number(o.discount_bps)/100}% off · Min ₹{Number(o.minimum_cents)/100}</button>)}</section>;
}
export function PersonalPicks({api,onAdd}:{api:Api;onAdd:(f:any)=>void}){
  const [items,setItems]=React.useState<any[]>([]);
  React.useEffect(()=>{let active=true;void api('/api/ai/recommendations',{method:'POST',body:'{}'}).then(r=>{if(active)setItems((r.items||[]).slice(0,6))}).catch(()=>{});return()=>{active=false};},[api]);
  if(!items.length)return null;
  return <section className="discover-wrap personal-picks"><h2>Picks for you</h2><p>Suggestions based on available catalog and activity.</p>
    <div className="venue-grid">{items.map(f=><article className="venue-card" key={f.id}>
      {f.image_url&&<div className="venue-photo"><img src={f.image_url} alt="" loading="lazy"/></div>}
      <div className="venue-details"><h3>{f.name}</h3><p>{f.restaurant} · ₹{Number(f.price).toFixed(0)}</p>
        {f.orderable!==false&&<button className="outline" onClick={()=>onAdd(f)}>+ Add</button>}</div></article>)}</div>
  </section>;
}
