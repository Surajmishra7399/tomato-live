import { Offers } from './CustomerExtras';
import React from 'react';
import { AddressBook, type DeliveryAddress } from './AddressBook';

type Food={id:string;name:string;price:number;restaurant_id:string;orderable?:boolean};
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function CartDetails<T extends Food>({api,enabled,cart,setCart,address,setAddress,instructions,setInstructions,coupon,setCoupon,onQuote,scheduledAt,setScheduledAt}:{
  api:Api;enabled:boolean;cart:T[];setCart:React.Dispatch<React.SetStateAction<T[]>>;
  address:DeliveryAddress|null;setAddress:(v:DeliveryAddress|null)=>void;instructions:Record<string,string>;
  setInstructions:React.Dispatch<React.SetStateAction<Record<string,string>>>;coupon:string;setCoupon:(v:string)=>void;
  onQuote:(v:boolean,details?:any)=>void;
  scheduledAt:string;setScheduledAt:(v:string)=>void;
}){
  const [quote,setQuote]=React.useState<any>(null),[error,setError]=React.useState('');
  const grouped=Array.from(new Map(cart.map(f=>[f.id,f])).values());
  const items=grouped.map(f=>({menuItemId:f.id,quantity:cart.filter(x=>x.id===f.id).length,instructions:instructions[f.id]||''}));
  const testMode=cart.length>0&&cart.every(f=>f.orderable===false&&f.restaurant_id==='8e50a3f0-2500-4000-8000-000000000001');
  const signature=JSON.stringify({restaurantId:cart[0]?.restaurant_id,items,...address,coupon,testMode,...(!testMode&&scheduledAt?{scheduledAt}:{})});
  React.useEffect(()=>{
    let active=true;setQuote(null);onQuote(false);setError('');
    if(!enabled||!address||!cart.length||(cart.some(f=>f.orderable===false)&&!testMode))return;
    const timer=window.setTimeout(()=>{void api('/api/checkout/quote',{method:'POST',body:signature}).then(q=>{
      if(active){setQuote(q);onQuote(Boolean(q.paymentsAvailable),q);}
    }).catch(e=>{if(active){const message=e instanceof Error?e.message:'Checkout unavailable';setError(message);onQuote(false,{error:message});}});},250);
    return ()=>{active=false;clearTimeout(timer);};
  },[signature,enabled,api,onQuote]);
  function change(f:T,delta:number){setCart(old=>{
    const count=old.filter(x=>x.id===f.id).length;
    if(delta>0)return count<20?[...old,f]:old;
    const index=old.findIndex(x=>x.id===f.id);return old.filter((_,i)=>i!==index);
  });}
  return <>
    {!cart.length&&<p>Your bag is empty. Add a dish using the + button.</p>}
    {grouped.map(f=><div className="cart-item-detail" key={f.id}><div className="cart-item-line"><b>{f.name}</b>
      <div className="quantity-control"><button aria-label={'Remove '+f.name} onClick={()=>change(f,-1)}>−</button>
        <span>{cart.filter(x=>x.id===f.id).length}</span><button aria-label={'Add '+f.name} onClick={()=>change(f,1)}>+</button></div></div>
      <label>Cooking instructions<input maxLength={250} value={instructions[f.id]||''} placeholder="Optional" onChange={e=>setInstructions(old=>({...old,[f.id]:e.target.value}))}/></label>
    </div>)}
    {!!cart.length&&<><AddressBook api={api} enabled={enabled} value={address} onChange={setAddress}/>
      <Offers api={api} onCoupon={setCoupon}/><label className="coupon-input">Coupon code<input value={coupon} onChange={e=>setCoupon(e.target.value.toUpperCase())} placeholder="Optional" maxLength={40}/></label>
      {!testMode&&<label>Delivery timing<select value={scheduledAt?'scheduled':'now'} onChange={e=>setScheduledAt(e.target.value==='now'?'':new Date(Date.now()+60*60000).toISOString())}>
        <option value="now">As soon as possible</option><option value="scheduled">Schedule delivery</option></select></label>}
      {!testMode&&scheduledAt&&<label>Requested delivery time (local time)<input type="datetime-local"
        value={new Date(new Date(scheduledAt).getTime()-new Date(scheduledAt).getTimezoneOffset()*60000).toISOString().slice(0,16)}
        onChange={e=>{if(e.target.value&&Number.isFinite(Date.parse(e.target.value)))setScheduledAt(new Date(e.target.value).toISOString());}}/>
        <small>Choose 30 minutes to 7 days ahead. The restaurant must accept your request.</small></label>}</>}
    <div className="checkout-totals"><div><span>Subtotal</span><b>₹{cart.reduce((s,f)=>s+Number(f.price),0).toFixed(2)}</b></div>
      {quote&&<><div><span>Delivery fee</span><b>₹{Number(quote.deliveryFee).toFixed(2)}</b></div>
        <div><span>Tax</span><b>₹{Number(quote.tax).toFixed(2)}</b></div><div><span>Discount</span><b>−₹{Number(quote.discount).toFixed(2)}</b></div>
        <div className="total"><span>Total</span><b>₹{Number(quote.total).toFixed(2)}</b></div></>}
    </div>
    {error&&<p className="workflow-error" role="status">{error}</p>}
    {quote&&!quote.paymentsAvailable&&<p role="status">Online payments are unavailable. No order can be placed yet.</p>}
    {testMode?<p role="status">Sample kitchen · Test checkout only. No payment or delivery will take place.</p>:
      cart.some(f=>f.orderable===false)&&<p role="status">Some dishes have no connected restaurant. Remove them before checkout.</p>}
  </>;
}
