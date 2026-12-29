import React from 'react';
import { AddressBook, type DeliveryAddress } from './AddressBook';
type Api=(path:string,options?:RequestInit)=>Promise<any>;
export function LocationPicker({api,enabled,value,onChange}:{api:Api;enabled:boolean;value:DeliveryAddress|null;onChange:(v:DeliveryAddress|null)=>void}){
  const [open,setOpen]=React.useState(false),[draft,setDraft]=React.useState(value);
  return <>
    <button className="location-trigger" onClick={()=>{setDraft(value);setOpen(true)}}>⌖ <span>{value?.address||'Set delivery location'}</span> ▾</button>
    {open&&<div className="overlay" onClick={()=>setOpen(false)}><div className="auth-card location-dialog" role="dialog" aria-modal="true" aria-label="Delivery location" onClick={e=>e.stopPropagation()}>
      <button className="close" aria-label="Close location picker" onClick={()=>setOpen(false)}>×</button>
      <h2>Delivery location</h2><p>Choose your address and map pin for checkout.</p>
      <AddressBook api={api} enabled={enabled} value={draft} onChange={setDraft}/>
      <button className="primary full" disabled={!draft} onClick={()=>{onChange(draft);setOpen(false)}}>Use this location</button>
    </div></div>}
  </>;
}
export function MobileCustomerNav({onOrders,onSaved,onBag}:{onOrders:()=>void;onSaved:()=>void;onBag:()=>void}){
  return <nav className="mobile-customer-nav" aria-label="Customer shortcuts">
    <button onClick={()=>window.scrollTo({top:0,behavior:'smooth'})}><span>⌂</span>Explore</button>
    <button onClick={onOrders}><span>▤</span>Orders</button>
    <button onClick={onSaved}><span>♡</span>Saved</button>
    <button onClick={onBag}><span>▣</span>Bag</button>
  </nav>;
}
