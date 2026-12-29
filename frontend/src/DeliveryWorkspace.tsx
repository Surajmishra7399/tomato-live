import { OrderEngagement, SupportTickets } from './RestaurantExplorer';
import React from 'react';
import { demoFoods } from './demoCatalog';
import { AIWorkspace } from './AIWorkspace';
import { ForecastPanel, OrderPrediction } from './PredictionPanels';
import { LiveMap, TrackingStream } from './LiveMap';
import { PaymentPanel } from './PaymentPanel';

type Api = (path:string, options?:RequestInit)=>Promise<any>;
const post=(body:unknown):RequestInit=>({method:'POST',body:JSON.stringify(body)});
const message=(error:unknown)=>error instanceof Error?error.message:'Request failed';
const locate=()=>new Promise<GeolocationPosition>((resolve,reject)=>{
  if (!navigator.geolocation) { reject(new Error('Location is unavailable in this browser.')); return; }
  navigator.geolocation.getCurrentPosition(resolve,()=>reject(new Error('Location unavailable. Allow location access and try again.')),
    {enableHighAccuracy:true,timeout:10000,maximumAge:0});
});
const coords=(position:GeolocationPosition)=>({latitude:position.coords.latitude,longitude:position.coords.longitude});
const shortId=(id:string)=>id.slice(0,8).toUpperCase();

export function CheckoutLocation({value,onChange,api}:{value:{latitude:number;longitude:number}|null;onChange:(v:{latitude:number;longitude:number}|null)=>void;api:Api}) {
  const [lat,setLat]=React.useState(''),[lng,setLng]=React.useState('');
  const [error,setError]=React.useState(''),[demo,setDemo]=React.useState(false);
  React.useEffect(()=>{void api('/api/checkout/options').then(r=>setDemo(r.localDemoPayments)).catch(()=>{});},[api]);
  function change(a:string,b:string) {
    setLat(a);setLng(b);
    const latitude=Number(a),longitude=Number(b);
    onChange(a.trim()&&b.trim()&&Number.isFinite(latitude)&&Number.isFinite(longitude)&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180?{latitude,longitude}:null);
  }
  return <div className="workflow-form checkout-location">
    <b>Delivery location</b>
    <button type="button" className="outline" onClick={()=>{setError('');void locate().then(p=>{const c=coords(p);change(String(c.latitude),String(c.longitude));}).catch(e=>setError(message(e)));}}>Use my location</button>
    <label>Latitude<input type="number" step="any" min="-90" max="90" value={lat} onChange={e=>change(e.target.value,lng)}/></label>
    <label>Longitude<input type="number" step="any" min="-180" max="180" value={lng} onChange={e=>change(lat,e.target.value)}/></label>
    {value&&<small>Delivery coordinates set.</small>}
    {error&&<small role="status">{error}</small>}
    {demo&&<small>Local demo checkout · Payment is simulated. No money is charged.</small>}
  </div>;
}

export function CustomerTracking({api,orders,onRefresh,onReorder}:{api:Api;orders:any[];onRefresh?:()=>void;onReorder:(items:any[])=>void}) {
  const [selected,setSelected]=React.useState('');
  const [error,setError]=React.useState('');
  const current=orders.find(o=>o.id===selected);
  return <div className="customer-tracking">
    {orders.map(o=><button className="order-row tracking-button" key={o.id} onClick={()=>setSelected(selected===o.id?'':o.id)}>
      <span>#{shortId(o.id)}</span><b>{o.status}</b></button>)}
    {selected&&<article className="workflow-card">
      {current&&<>{current.scheduled_at&&<p>Scheduled · {new Date(current.scheduled_at).toLocaleString()}</p>}<p>Delivery: {current.delivery_address||'Address not recorded'}</p>
        <p>Receipt · Subtotal ₹{Number(current.subtotal||0).toFixed(2)} · Delivery ₹{Number(current.delivery_fee||0).toFixed(2)} · Tax ₹{Number(current.tax||0).toFixed(2)} · Discount ₹{Number(current.discount||0).toFixed(2)}</p>
        <b>Total ₹{Number(current.total).toFixed(2)}</b>
        <OrderEngagement api={api} id={current.id} status={current.status} onReorder={onReorder}/>
        <SupportTickets api={api} orderId={current.id}/>
        {current.refund_status&&<p>Refund: {current.refund_status.replaceAll('_',' ').toLowerCase()}</p>}
        {current.status==='PLACED'&&<button className="outline" onClick={()=>{
          if(!window.confirm('Cancel this order?'))return;
          void api('/api/orders/'+selected+'/status',post({status:'CANCELLED'})).then(()=>{onRefresh?.();setError('');}).catch(e=>setError(message(e)));
        }}>Cancel order</button>}
      </>}
      {error&&<p role="status">{error}</p>}
      {orders.find(o=>o.id===selected)?.status==='PLACED'&&<PaymentPanel api={api} id={selected}/>}
      <TrackingStream key={selected} id={selected}/>
    </article>}
    {selected&&<AIWorkspace key={selected} api={api} role="CUSTOMER" orderId={selected}/>}
  </div>;
}

export function RiderWorkspace({api}:{api:Api}) {
  const [data,setData]=React.useState<any>(null),[history,setHistory]=React.useState<any[]>([]);
  const [insights,setInsights]=React.useState<any>(null);
  const [error,setError]=React.useState(''),[busy,setBusy]=React.useState(false),[now,setNow]=React.useState(Date.now());
  const [fixed,setFixed]=React.useState(()=>sessionStorage.getItem('tomato-test-location')!=null);
  const [lat,setLat]=React.useState(''),[lng,setLng]=React.useState('');
  const refresh=React.useCallback(async()=>{
    try {
      const [current,past,stats]=await Promise.all([api('/api/riders/me'),api('/api/riders/me/history'),api('/api/riders/me/insights')]);
      setData(current); setHistory(past.deliveries);setInsights(stats);
    } catch(e) { setError(message(e)); }
  },[api]);
  React.useEffect(()=>{
    void refresh();
    const poll=window.setInterval(()=>void refresh(),3000);
    const clock=window.setInterval(()=>setNow(Date.now()),1000);
    return ()=>{clearInterval(poll);clearInterval(clock);};
  },[refresh]);
  const riderId=data?.rider?.id as string|undefined;
  const online=Boolean(data?.rider?.online);
  React.useEffect(()=>{
    if (!online || !riderId) return;
    let stopped=false, pending=false;
    const ping=async()=>{
      if (pending) return;
      pending=true;
      try {
        const saved=sessionStorage.getItem('tomato-test-location');
        const location=saved?JSON.parse(saved):coords(await locate());
        if (!stopped) await api('/api/riders/'+riderId+'/location',post(location));
      } catch(e) { if (!stopped) setError(message(e)); }
      finally { pending=false; }
    };
    const timer=window.setInterval(()=>void ping(),5000);
    return ()=>{stopped=true;clearInterval(timer);};
  },[api,online,riderId]);
  async function action(fn:()=>Promise<unknown>) {
    setBusy(true);setError('');
    try { await fn(); await refresh(); } catch(e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  const availability=()=>action(async()=>{
    if (online) {
      await api('/api/riders/me/availability',post({online:false}));
      sessionStorage.removeItem('tomato-test-location');
    } else {
      let location:{latitude:number;longitude:number};
      if (fixed && import.meta.env.DEV) {
        if (!lat.trim()||!lng.trim()||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lng))||Math.abs(Number(lat))>90||Math.abs(Number(lng))>180) throw new Error('Enter valid test coordinates.');
        location={latitude:Number(lat),longitude:Number(lng)};
      } else location=coords(await locate());
      await api('/api/riders/me/availability',post({online:true,...location}));
      if (fixed && import.meta.env.DEV) sessionStorage.setItem('tomato-test-location',JSON.stringify(location));
      else sessionStorage.removeItem('tomato-test-location');
    }
  });
  const offer=(id:string,decision:'accept'|'reject')=>action(()=>api('/api/riders/'+riderId+'/offers/'+id+'/'+decision,post({})));
  const update=(id:string,status:string)=>action(()=>api('/api/orders/'+id+'/status',post({status})));
  return <section className="workflow">
    <div className="workflow-head"><div><div className="eyebrow">RIDER WORKSPACE</div><h2>Delivery dashboard</h2></div>
      <button className={online?'outline':'primary'} disabled={busy||!data} onClick={availability}>{online?'Go offline':'Go online'}</button></div>
    <p>{online?'Online · Location updates while this page is open.':'Offline · Enable location to receive nearby offers.'}</p>
    {import.meta.env.DEV && !online&&<div className="workflow-form">
      <label className="workflow-check"><input type="checkbox" checked={fixed} onChange={e=>setFixed(e.target.checked)}/> Use fixed coordinates for local testing</label>
      {fixed&&<><label>Latitude<input type="number" step="any" value={lat} onChange={e=>setLat(e.target.value)}/></label>
        <label>Longitude<input type="number" step="any" value={lng} onChange={e=>setLng(e.target.value)}/></label></>}
    </div>}
    {error&&<p className="workflow-error" role="status">{error}</p>}
    {insights&&<div className="stats"><div><b>{insights.completed}</b><small>COMPLETED</small></div>
      <div><b>{insights.average_minutes==null?'—':Number(insights.average_minutes).toFixed(1)+' min'}</b><small>AVG DELIVERY</small></div>
      <div><b>{insights.closed_offers?Math.round(100*insights.accepted_offers/insights.closed_offers)+'%':'—'}</b><small>OFFER ACCEPTANCE</small></div>
      <div><b>₹{(Number(insights.earnings_cents)/100).toFixed(2)}</b><small>RECORDED EARNINGS</small></div></div>}
    <h3>Delivery offers</h3>
    {!data?<p>Loading rider profile…</p>:!data.offers.length?<p>No offers right now.</p>:data.offers.map((o:any)=><article className="workflow-card" key={o.offer_id}>
      <b>{o.restaurant}</b><p>Order #{shortId(o.order_id)} · {Math.max(0,Math.ceil((new Date(o.expires_at).getTime()-now)/1000))}s remaining</p>
      <div className="workflow-actions"><button className="primary" disabled={busy||now>=new Date(o.expires_at).getTime()} onClick={()=>void offer(o.offer_id,'accept')}>Accept</button>
        <button className="outline" disabled={busy} onClick={()=>void offer(o.offer_id,'reject')}>Reject</button></div>
    </article>)}
    <h3>Active deliveries</h3>
    {!data?.deliveries.length?<p>No active deliveries.</p>:data.deliveries.map((d:any)=><article className="workflow-card" key={d.id}>
      <b>Order #{shortId(d.id)} · {d.status}</b><p>Pickup · {d.restaurant}</p>
      <OrderPrediction api={api} id={d.id}/>
      <details><summary>Delivery map</summary><LiveMap points={[
        ...(d.pickup_latitude==null?[]:[{latitude:d.pickup_latitude,longitude:d.pickup_longitude,label:'Pickup'}]),
        {latitude:d.customer_latitude,longitude:d.customer_longitude,label:'Drop-off'},
        ...(online&&data.rider.latitude!=null?[{latitude:data.rider.latitude,longitude:data.rider.longitude,label:'Rider'}]:[])
      ]}/></details>
      <div className="workflow-actions">
        {d.pickup_latitude!=null&&<a href={'https://www.google.com/maps/dir/?api=1&destination='+d.pickup_latitude+','+d.pickup_longitude} target="_blank" rel="noreferrer">Pickup directions ↗</a>}
        <a href={'https://www.google.com/maps/dir/?api=1&destination='+d.customer_latitude+','+d.customer_longitude} target="_blank" rel="noreferrer">Drop-off directions ↗</a>
        <button className="primary" disabled={busy} onClick={()=>void update(d.id,d.status==='ASSIGNED'?'PICKED_UP':'DELIVERED')}>{d.status==='ASSIGNED'?'Confirm pickup':'Confirm delivery'}</button>
      </div>
    </article>)}
    <h3>Delivery history</h3>
    {!history.length?<p>No completed deliveries yet.</p>:history.map(d=><div className="order-row" key={d.id}><span>#{shortId(d.id)} · {d.restaurant}</span><b>{d.status}</b></div>)}
  </section>;
}

export function RestaurantWorkspace({api}:{api:Api}) {
  const [data,setData]=React.useState<any>(null),[orders,setOrders]=React.useState<any[]>([]);
  const [insights,setInsights]=React.useState<any>(null);
  const [error,setError]=React.useState(''),[busy,setBusy]=React.useState(false);
  const [name,setName]=React.useState(''),[lat,setLat]=React.useState(''),[lng,setLng]=React.useState('');
  const [item,setItem]=React.useState(''),[price,setPrice]=React.useState(''),[category,setCategory]=React.useState('Lunch');
  const [photo,setPhoto]=React.useState('');
  const [vegetarian,setVegetarian]=React.useState(false),[spicy,setSpicy]=React.useState(false);
  const refresh=React.useCallback(async()=>{
    try {
      const [profile,list,stats]=await Promise.all([api('/api/restaurant/me'),api('/api/restaurant/orders'),api('/api/restaurant/me/insights')]);
      setData(profile);setOrders(list.orders);setInsights(stats);
    } catch(e) {setError(message(e));}
  },[api]);
  React.useEffect(()=>{void refresh();const timer=window.setInterval(()=>void refresh(),5000);return ()=>clearInterval(timer);},[refresh]);
  async function action(fn:()=>Promise<unknown>) {
    setBusy(true);setError('');
    try {await fn();await refresh();}catch(e){setError(message(e));}finally{setBusy(false);}
  }
  const status=(id:string,value:string)=>action(()=>api('/api/orders/'+id+'/status',post({status:value})));
  return <section className="workflow">
    <div className="eyebrow">KITCHEN WORKSPACE</div><h2>Restaurant dashboard</h2>
    {error&&<p className="workflow-error" role="status">{error}</p>}
    {!data?<p>Loading kitchen…</p>:!data.restaurant?<form className="workflow-form" onSubmit={e=>{e.preventDefault();void action(()=>api('/api/restaurant/me',post({name,latitude:Number(lat),longitude:Number(lng)})));}}>
      <h3>Set up your kitchen</h3><label>Restaurant name<input required value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>Latitude<input type="number" step="any" min="-90" max="90" required value={lat} onChange={e=>setLat(e.target.value)}/></label>
      <label>Longitude<input type="number" step="any" min="-180" max="180" required value={lng} onChange={e=>setLng(e.target.value)}/></label>
      <button type="button" className="outline" onClick={()=>void action(async()=>{const p=coords(await locate());setLat(String(p.latitude));setLng(String(p.longitude));})}>Use current location</button>
      <button className="primary" disabled={busy}>Create kitchen</button>
    </form>:<>
      <div className="workflow-head"><div><h3>{data.restaurant.name}</h3><p>{data.restaurant.is_open?'Open for orders':'Closed'}</p></div>
        <button className="outline" disabled={busy} onClick={()=>void action(()=>api('/api/restaurant/me/availability',post({open:!data.restaurant.is_open})))}>{data.restaurant.is_open?'Close kitchen':'Open kitchen'}</button></div>
      <KitchenSettings key={data.restaurant.id} kitchen={data.restaurant} busy={busy}
        onSave={v=>action(()=>api('/api/restaurant/me/settings',{method:'PATCH',body:JSON.stringify(v)}))}/>
      {insights&&<div className="stats"><div><b>{insights.summary.orders}</b><small>ORDERS</small></div>
        <div><b>{insights.summary.delivered}</b><small>DELIVERED</small></div>
        <div><b>₹{(Number(insights.summary.revenue_cents)/100).toFixed(2)}</b><small>DELIVERED SALES</small></div></div>}
      <ForecastPanel api={api} restaurantId={data.restaurant.id}/>
      <h3>Incoming orders</h3>
      {!orders.length?<p>No orders yet.</p>:orders.map(o=><article className="workflow-card" key={o.id}>
        <b>Order #{shortId(o.id)} · {o.status}</b>{o.scheduled_at&&<p>Requested delivery · {new Date(o.scheduled_at).toLocaleString()}</p>}<p>₹{Number(o.total).toFixed(0)}</p>
        {o.items?.map((i:any)=><p key={i.name}>{i.quantity} × {i.name}{i.instructions?' · '+i.instructions:''}</p>)}
        {!o.paid&&o.status==='PLACED'&&<p>Awaiting payment confirmation</p>}
        <OrderPrediction api={api} id={o.id}/>
        <div className="workflow-actions">
          {({PLACED:'ACCEPTED',ACCEPTED:'PREPARING',PREPARING:'READY'} as Record<string,string>)[o.status]&&
            <button className="primary" disabled={busy} onClick={()=>void status(o.id,({PLACED:'ACCEPTED',ACCEPTED:'PREPARING',PREPARING:'READY'} as Record<string,string>)[o.status])}>
              {o.status==='PLACED'?'Accept order':o.status==='ACCEPTED'?'Start preparing':'Mark ready'}</button>}
          {['PLACED','ACCEPTED','PREPARING','READY'].includes(o.status)&&<button className="outline" disabled={busy} onClick={()=>void status(o.id,'CANCELLED')}>Cancel</button>}
        </div>
      </article>)}
      <h3>Menu</h3>
      <p>Start with the sample dishes and adjust prices and availability for your kitchen.</p>
      <button className="outline" disabled={busy} onClick={()=>void action(async()=>{
        const existing=new Set<string>(data.menu.map((m:any)=>String(m.name).toLowerCase()));
        for(const dish of demoFoods){
          if(existing.has(dish.name.toLowerCase()))continue;
          await api('/api/restaurant/me/menu',post({name:dish.name,price:dish.price,category:dish.category,
            vegetarian:dish.vegetarian,spicy:dish.spicy,image_url:dish.image_url}));
        }
      })}>Import sample dishes</button>
      {data.menu.map((m:any)=><MenuEditor key={m.id} item={m} busy={busy} onSave={v=>action(()=>api('/api/restaurant/me/menu/'+m.id,{method:'PATCH',body:JSON.stringify(v)}))}/>)}
      {insights?.items?.length>0&&<><h3>Dish performance</h3>{insights.items.map((m:any)=><div className="order-row" key={m.id}><span>{m.name}</span><b>{m.sold} sold</b></div>)}</>}
      <form className="workflow-form" onSubmit={e=>{e.preventDefault();void action(async()=>{
        await api('/api/restaurant/me/menu',post({name:item,price:Number(price),category,vegetarian,spicy,image_url:photo||undefined}));
        setItem('');setPrice('');setPhoto('');
      });}}>
        <h3>Add menu item</h3><label>Dish name<input required value={item} onChange={e=>setItem(e.target.value)}/></label>
        <label>Price (₹)<input required type="number" min="0.01" step="0.01" value={price} onChange={e=>setPrice(e.target.value)}/></label>
        <label>Category<input required value={category} onChange={e=>setCategory(e.target.value)}/></label>
        <label>Photo URL<input value={photo} onChange={e=>setPhoto(e.target.value)} placeholder="https://…"/></label>
        <label className="workflow-check"><input type="checkbox" checked={vegetarian} onChange={e=>setVegetarian(e.target.checked)}/> Vegetarian</label>
        <label className="workflow-check"><input type="checkbox" checked={spicy} onChange={e=>setSpicy(e.target.checked)}/> Spicy</label>
        <button className="primary" disabled={busy}>Add dish</button>
      </form>
    </>}
  </section>;
}

function KitchenSettings({kitchen,busy,onSave}:{kitchen:any;busy:boolean;onSave:(v:unknown)=>Promise<void>}){
  const [address,setAddress]=React.useState(kitchen.street_address||''),[opens,setOpens]=React.useState(kitchen.opens_at?.slice(0,5)||'09:00');
  const [closes,setCloses]=React.useState(kitchen.closes_at?.slice(0,5)||'22:00'),[radius,setRadius]=React.useState(String(kitchen.service_radius_km||5));
  const [fee,setFee]=React.useState(String((kitchen.delivery_fee_cents||0)/100)),[tax,setTax]=React.useState(String((kitchen.tax_bps||0)/100));
  return <details className="workflow-card"><summary>Address, hours and delivery settings</summary>
    <form className="workflow-form" onSubmit={e=>{e.preventDefault();void onSave({address,opensAt:opens,closesAt:closes,radiusKm:Number(radius),deliveryFee:Number(fee),taxPercent:Number(tax)});}}>
      <label>Street address<input required minLength={5} value={address} onChange={e=>setAddress(e.target.value)}/></label>
      <label>Opens (India time)<input type="time" required value={opens} onChange={e=>setOpens(e.target.value)}/></label>
      <label>Closes (India time)<input type="time" required value={closes} onChange={e=>setCloses(e.target.value)}/></label>
      <label>Delivery radius (km)<input type="number" min="0.1" max="100" step="0.1" required value={radius} onChange={e=>setRadius(e.target.value)}/></label>
      <label>Delivery fee (₹)<input type="number" min="0" step="0.01" required value={fee} onChange={e=>setFee(e.target.value)}/></label>
      <label>Tax (%)<input type="number" min="0" max="100" step="0.01" required value={tax} onChange={e=>setTax(e.target.value)}/></label>
      <button className="primary" disabled={busy}>Save settings</button>
    </form></details>;
}

function MenuEditor({item,busy,onSave}:{item:any;busy:boolean;onSave:(v:unknown)=>Promise<void>}) {
  const [name,setName]=React.useState(item.name),[price,setPrice]=React.useState(String(item.price_cents/100));
  const [available,setAvailable]=React.useState(Boolean(item.available));
  React.useEffect(()=>{setName(item.name);setPrice(String(item.price_cents/100));setAvailable(item.available);},[item.name,item.price_cents,item.available]);
  return <details className="workflow-card"><summary>{item.name} · ₹{item.price_cents/100} {item.available?'':'· Hidden'}</summary>
    <form className="workflow-form" onSubmit={e=>{e.preventDefault();void onSave({name,price:Number(price),available});}}>
      <label>Dish name<input required value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>Price (₹)<input required type="number" min="0.01" step="0.01" value={price} onChange={e=>setPrice(e.target.value)}/></label>
      <label className="workflow-check"><input type="checkbox" checked={available} onChange={e=>setAvailable(e.target.checked)}/> Available</label>
      <button className="primary" disabled={busy}>Save changes</button>
    </form></details>;
}
