import React from 'react';
import { RiderWorkspace, RestaurantWorkspace } from './DeliveryWorkspace';
import { OperationsWorkspace } from './OperationsWorkspace';
import { AIWorkspace } from './AIWorkspace';

export type View = 'customer' | 'restaurant' | 'rider' | 'operations';
type User = { id: string; email: string; role: string };
type Props = {
  view: Exclude<View, 'customer'>;
  user: User | null;
  orders: any[];
  analytics: any;
  busy: boolean;
  onSignIn: () => void;
  onRegister: () => void;
  onRefresh: () => void;
  api: (path:string, options?:RequestInit)=>Promise<any>;
};

const venues = [
  { name: 'Manohar Dairy & Restaurant', cuisine: 'Vegetarian · Sweets', url: 'https://www.manohardairy.com/' },
  { name: 'Sagar Gaire', cuisine: 'Fast food · Indian', url: 'https://sagargairefastfoodcorner.com/' },
  { name: 'Naveen’s Bapu Ki Kutia', cuisine: 'Vegetarian · North Indian', url: 'https://www.nbkkfoods.com/' },
  { name: 'Shahnama', cuisine: 'Bhopali · Multi cuisine', url: 'https://www.jehannuma.com/palace-bhopal/dining/shahnama-all-day-dining.html' },
  { name: 'Under the Mango Tree', cuisine: 'Indian · Barbecue', url: 'https://www.jehannuma.com/palace-bhopal/dining/under-the-mango-tree-indian-barbeque.html' },
  { name: 'The Coriander Leaf', cuisine: 'Fine dining · Regional', url: 'https://www.jehannuma.com/retreat-bhopal/dining/the-coriander-leaf.html' },
];
const venuePhotos = ['manohar', 'sagar', 'bapu', 'shahnama', 'mango', 'coriander'];

export function Portal({view, user, orders, analytics, busy, onSignIn, onRegister, onRefresh, api}: Props) {
  const [partner,setPartner]=React.useState<any>(null);
  const requiredRole = view === 'restaurant' ? 'RESTAURANT' : view === 'rider' ? 'RIDER' : 'ADMIN';
  const authorized = user?.role === requiredRole;
  React.useEffect(()=>{
    if(authorized&&requiredRole!=='ADMIN')void api('/api/partners/status').then(setPartner).catch(()=>setPartner({status:'UNAVAILABLE'}));
    else setPartner(null);
  },[authorized,requiredRole,api]);
  const title = view === 'restaurant' ? 'Restaurant workspace' : view === 'rider' ? 'Rider workspace' : 'Operations workspace';
  const description = view === 'restaurant' ? 'Manage incoming orders for your kitchen.' : view === 'rider' ? 'See delivery offers assigned to your rider account.' : 'View order activity across the platform.';
  if(view==='rider'&&!authorized)return <main className="portal-page rider-landing">
    <section className="rider-welcome">
      <div><div className="eyebrow">TOMATO LIVE · DELIVERY PARTNERS</div>
        <h1>Rider workspace<em>.</em></h1>
        <p>Manage nearby delivery offers, pickup directions and completed trips from one workspace.</p>
        <div className="workflow-actions"><button className="primary" onClick={onSignIn}>Sign in as rider →</button>
          <button className="outline" onClick={onRegister}>Create rider account</button></div>
      </div><div className="rider-welcome-icon" aria-hidden="true">🛵</div>
    </section>
    <section className="rider-steps"><h2>Getting started</h2>
      <div className="rider-step-grid">{[
        ['01','Create an account','Register with your rider email and password.'],
        ['02','Partner approval','Operations must verify and approve your rider account.'],
        ['03','Go online','Allow location access to receive nearby offers once approved.']
      ].map(([n,t,d])=><article key={n}><span>{n}</span><h3>{t}</h3><p>{d}</p></article>)}</div>
    </section>
  </main>;
  return <div className="portal-page">
    {view==='restaurant'&&!authorized?<section className="restaurant-welcome">
      <div className="restaurant-welcome-copy"><div className="eyebrow">TOMATO LIVE · RESTAURANT PARTNERS</div>
        <h1>Grow your kitchen<em>.</em></h1>
        <p>Join Tomato Live to manage your menu, receive orders and reach customers in Bhopal.</p>
        <div className="workflow-actions"><button className="primary" onClick={onRegister}>Register your restaurant →</button>
          <button className="outline" onClick={onSignIn}>Partner sign in</button></div>
      </div><div className="restaurant-welcome-photo"><img src="/food/hero-indian-feast.jpg" alt="Indian meal presentation"/></div>
    </section>:<div className="portal-heading"><div className="eyebrow">TOMATO LIVE</div><h1>{title}<em>.</em></h1><p>{description}</p></div>}
    {view==='restaurant'&&!authorized?<section className="restaurant-steps">
      <div className="eyebrow">PARTNER GUIDE</div><h2>Start accepting orders</h2>
      <div className="rider-step-grid">{[
        ['01','Create your account','Register as a restaurant partner.'],
        ['02','Complete verification','Operations reviews your partner details before access.'],
        ['03','Publish your menu','Set up your kitchen, add dishes and manage availability.']
      ].map(([n,t,d])=><article key={n}><span>{n}</span><h3>{t}</h3><p>{d}</p></article>)}</div>
    </section>:null}

    {authorized&&requiredRole!=='ADMIN'&&partner?.status!=='APPROVED'?<section className="workflow-card">
      <h2>Partner approval</h2><p>Status · {partner?.status||'Checking'}</p>
      <p>{partner?.reason||'Platform operations must verify your account before workspace access.'}</p>
    </section>:<>
    {authorized&&<AIWorkspace api={api} role={requiredRole}/>}
    {view==='restaurant'&&!authorized?null:
    authorized && view==='rider' ? <RiderWorkspace api={api}/> :
      authorized && view==='restaurant' ? <RestaurantWorkspace api={api}/> :
      authorized && view==='operations' ? <OperationsWorkspace api={api}/> :
    <section className="portal-panel">
      <div className="portal-panel-head"><div><div className="eyebrow">YOUR WORKSPACE</div><h2>{view === 'rider' ? 'Delivery offers' : view === 'restaurant' ? 'Kitchen orders' : 'Platform overview'}</h2></div>
        {authorized && <button className="outline" onClick={onRefresh} disabled={busy}>{busy ? 'Loading…' : 'Refresh'}</button>}
      </div>
      {!authorized ? <div className="portal-empty"><p>Sign in with {view === 'operations' ? 'an administrator' : `a ${view}`} account to view your workspace.</p><button className="primary" onClick={onSignIn}>Sign in to continue →</button></div>
        : view === 'operations' ? analytics ? <div className="stats"><div><b>{analytics.orders_today}</b><small>ORDERS TODAY</small></div><div><b>{analytics.active_orders}</b><small>ACTIVE ORDERS</small></div><div><b>{analytics.completed_orders}</b><small>DELIVERED</small></div></div> : <p>Loading platform activity…</p>
        : orders.length ? <div>{orders.map(o => <div className="order-row" key={o.id || o.offer_id}><span>{o.id || o.order_id}</span><b>{o.status || 'DELIVERY OFFER'}</b></div>)}</div>
        : <div className="portal-empty"><p>{view === 'rider' ? 'No delivery offers right now.' : 'No incoming kitchen orders right now.'}</p></div>}
    </section>}
    </>}
    {view === 'restaurant' && <section className="directory"><div className="eyebrow">BHOPAL DINING GUIDE</div><h2>Explore local <em>restaurants.</em></h2><p>Explore restaurant websites for menus and details. These listings are independent of Tomato Live ordering.</p>
      <div className="venue-grid">{venues.map((venue, i) => <article className="venue-card" key={venue.name}>
        <div className="venue-photo"><img src={`/venues/${venuePhotos[i]}.jpg`} alt="" loading="lazy"/><span>Illustrative photo</span></div>
        <div className="venue-details"><small>{venue.cuisine}</small><h3>{venue.name}</h3><a href={venue.url} target="_blank" rel="noreferrer">Visit website ↗</a></div>
      </article>)}</div>
    </section>}
  </div>;
}

