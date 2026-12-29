import React from 'react';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
type Props={api:Api;customer:boolean;onSignIn:()=>void;onAdd:(food:any)=>void};
export function RestaurantExplorer({api,customer,onSignIn,onAdd}:Props){
  const [restaurants,setRestaurants]=React.useState<any[]>([]),[favorites,setFavorites]=React.useState<any[]>([]);
  const [detail,setDetail]=React.useState<any>(null),[error,setError]=React.useState(''),[loading,setLoading]=React.useState(true);
  const [filter,setFilter]=React.useState(''),[onlyFavorites,setOnlyFavorites]=React.useState(false);
  const [sort,setSort]=React.useState('recommended'),[feeOnly,setFeeOnly]=React.useState(false);
  React.useEffect(()=>{
    const show=()=>{if(customer)setOnlyFavorites(true);else onSignIn();};
    window.addEventListener('tomato-show-saved',show);
    return ()=>window.removeEventListener('tomato-show-saved',show);
  },[customer,onSignIn]);
  const [selected,setSelected]=React.useState('');
  React.useEffect(()=>{let active=true;setLoading(true);
    void api('/api/catalog/restaurants').then(r=>{if(active)setRestaurants(r)}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[api]);
  React.useEffect(()=>{if(!customer){setFavorites([]);setOnlyFavorites(false);return;}
    let active=true;void api('/api/engagement/favorites').then(r=>{if(active)setFavorites(r)}).catch(()=>{});return()=>{active=false};
  },[api,customer]);
  async function open(id:string){setSelected(id);setDetail(null);setError('');
    try{const data=await api('/api/catalog/restaurants/'+id);setDetail(data);}catch(e){setError(e instanceof Error?e.message:'Menu unavailable');}}
  async function toggle(id:string){if(!customer){onSignIn();return;}
    setError('');const saved=favorites.some(f=>f.id===id);
    try{await api('/api/engagement/favorites/'+id,{method:saved?'DELETE':'PUT',body:'{}'});
      setFavorites(await api('/api/engagement/favorites'));}catch(e){setError(e instanceof Error?e.message:'Could not update favorites');}}
  const list=(onlyFavorites?favorites:restaurants).filter(r=>r.name.toLowerCase().includes(filter.toLowerCase())&&(!feeOnly||Number(r.delivery_fee_cents)===0))
    .sort((a,b)=>sort==='rating'?Number(b.rating||0)-Number(a.rating||0):sort==='fee'?Number(a.delivery_fee_cents||0)-Number(b.delivery_fee_cents||0):0);
  return <section id="restaurant-explorer" className="discover-wrap restaurant-explorer">
    <div className="workflow-head"><div><div className="eyebrow">CONNECTED KITCHENS</div><h2>Restaurants near you</h2></div>
      <button className="outline" onClick={()=>customer?setOnlyFavorites(!onlyFavorites):onSignIn()}>{onlyFavorites?'All restaurants':'♥ Favorites'}</button></div>
    <label>Find a restaurant<input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Restaurant name"/></label>
      <div className="restaurant-filters"><label>Sort by<select value={sort} onChange={e=>setSort(e.target.value)}><option value="recommended">Recommended</option><option value="rating">Highest rated</option><option value="fee">Lowest delivery fee</option></select></label>
        <label className="workflow-check"><input type="checkbox" checked={feeOnly} onChange={e=>setFeeOnly(e.target.checked)}/> Free delivery</label></div>
    {error&&<p role="status">{error}</p>}
    {loading?<div className="venue-grid" role="status" aria-label="Loading restaurants">{[0,1,2].map(i=><div key={i} className="loading-card"/>)}</div>:list.length?<div className="venue-grid">{list.map(r=><article className="venue-card" key={r.id}>
      {r.image_url&&<div className="venue-photo"><img src={r.image_url} alt="" loading="lazy"/></div>}
      <div className="venue-details"><h3>{r.name}</h3><p>{r.street_address||'Address not provided'}</p>
        <p>{r.opens_at&&r.closes_at?'Hours · '+String(r.opens_at).slice(0,5)+' – '+String(r.closes_at).slice(0,5)+' IST':'Hours not provided'}</p>
        <small>{r.rating?'★ '+r.rating+' · '+r.review_count+' reviews':'New kitchen'} · {r.delivery_fee_cents!=null?'Delivery ₹'+(Number(r.delivery_fee_cents)/100).toFixed(0):'Fee unavailable'}</small>
        <div className="workflow-actions"><button className="primary" onClick={()=>void open(r.id)}>View menu</button>
          <button className="outline" onClick={()=>void toggle(r.id)}>{favorites.some(f=>f.id===r.id)?'♥ Saved':'♡ Save'}</button></div></div>
    </article>)}</div>:<p>{onlyFavorites?'No saved restaurants yet.':'No connected restaurants match. Check back when kitchens open.'}</p>}
    {selected&&<div className="overlay" onClick={()=>setSelected('')}><div className="auth-card restaurant-menu-dialog" role="dialog" aria-modal="true" aria-label="Restaurant menu" onClick={e=>e.stopPropagation()}>
      <button className="close" aria-label="Close menu" onClick={()=>setSelected('')}>×</button>
      {!detail?<p>{error||'Loading menu…'}</p>:<><div className="eyebrow">RESTAURANT MENU</div><h2>{detail.restaurant.name}</h2>
        <p>{detail.restaurant.street_address||'Address unavailable'} · Delivery ₹{(Number(detail.restaurant.delivery_fee_cents)/100).toFixed(2)}</p>
        <div className="menu-category-nav">{Array.from(new Set<string>(detail.menu.map((f:any)=>f.category||'Menu'))).map(c=><button className="outline" key={c} onClick={()=>document.getElementById('menu-category-'+c)?.scrollIntoView({behavior:'smooth'})}>{c}</button>)}</div>
        {Array.from(new Set<string>(detail.menu.map((f:any)=>f.category||'Menu'))).map(c=><section key={c} id={'menu-category-'+c}><h3>{c}</h3>
          {detail.menu.filter((f:any)=>(f.category||'Menu')===c).map((f:any)=><div className="cart-item-line" key={f.id}><div><b>{f.name}</b><p>₹{Number(f.price).toFixed(0)} · {f.vegetarian?'Vegetarian':'Non veg'}</p></div>
            {f.image_url&&<img className="menu-thumb" src={f.image_url} alt="" loading="lazy"/>}
            <button className="outline" onClick={()=>onAdd(f)}>+ Add</button></div>)}</section>)}
        <h3>Customer reviews</h3>{detail.reviews.length?detail.reviews.map((v:any,i:number)=><p key={i}>★ {v.rating}/5 · {v.comment||'No comment'}</p>):<p>No verified reviews yet.</p>}</>}
    </div></div>}
  </section>;
}
export function OrderEngagement({api,id,status,onReorder}:{api:Api;id:string;status:string;onReorder:(items:any[])=>void}){
  const [rating,setRating]=React.useState(5),[comment,setComment]=React.useState(''),[message,setMessage]=React.useState('');
  async function reorder(){try{const items=await api('/api/engagement/orders/'+id+'/reorder');
    if(!items.length){setMessage('These dishes are currently unavailable.');return;}onReorder(items);setMessage('Available dishes added to your bag.');}
    catch(e){setMessage(e instanceof Error?e.message:'Reorder failed');}}
  async function review(e:React.FormEvent){e.preventDefault();try{await api('/api/engagement/reviews',{method:'POST',body:JSON.stringify({orderId:id,rating,comment})});setMessage('Review saved.');}
    catch(e){setMessage(e instanceof Error?e.message:'Review failed');}}
  return <div className="workflow-card"><button className="outline" onClick={()=>void reorder()}>Reorder available dishes</button>
    {status==='DELIVERED'&&<form className="workflow-form" onSubmit={e=>void review(e)}><label>Restaurant rating<select value={rating} onChange={e=>setRating(Number(e.target.value))}>
      {[5,4,3,2,1].map(n=><option key={n}>{n}</option>)}</select></label><label>Review<textarea maxLength={1000} value={comment} onChange={e=>setComment(e.target.value)}/></label>
      <button className="primary">Save review</button></form>}
    {message&&<p role="status">{message}</p>}</div>;
}
export function SupportTickets({api,orderId}:{api:Api;orderId?:string}){
  const [message,setMessage]=React.useState(''),[tickets,setTickets]=React.useState<any[]>([]),[status,setStatus]=React.useState('');
  const refresh=React.useCallback(async()=>{setTickets(await api('/api/engagement/support'));},[api]);
  React.useEffect(()=>{void refresh().catch(()=>{});},[refresh]);
  async function submit(e:React.FormEvent){e.preventDefault();try{await api('/api/engagement/support',{method:'POST',body:JSON.stringify({message,orderId})});
    setMessage('');setStatus('Support request submitted.');await refresh();}catch(e){setStatus(e instanceof Error?e.message:'Request failed');}}
  return <section className="workflow-card"><h3>Contact support</h3><form className="workflow-form" onSubmit={e=>void submit(e)}>
    <label>Describe the issue<textarea required minLength={10} maxLength={2000} value={message} onChange={e=>setMessage(e.target.value)}/></label>
    <button className="primary">Submit request</button></form>{status&&<p role="status">{status}</p>}
    {tickets.map(t=><p key={t.id}>{t.status} · {t.message}{t.reply&&' · '+t.reply}</p>)}</section>;
}
