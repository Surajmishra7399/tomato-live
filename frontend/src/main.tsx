import { ThemeSwitch, OrderAlerts, PersonalPicks } from './CustomerExtras';
import { LocationPicker, MobileCustomerNav } from './CustomerNavigation';
import { SiteFooter } from './SiteFooter';
import { PolicyPage, policyLinks } from './PolicyPage';
import { AccountRecovery } from './AccountRecovery';
import { RestaurantExplorer, SupportTickets } from './RestaurantExplorer';
import React from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import { Portal, type View } from './Portal';
import { CustomerTracking } from './DeliveryWorkspace';
import { CartDetails } from './CartDetails';
import { AddressBook, type DeliveryAddress } from './AddressBook';
import { AIWorkspace } from './AIWorkspace';
import { PaymentPanel } from './PaymentPanel';
import { demoFoods } from './demoCatalog';
import { Discovery } from './Discovery';
import { FoodGuide } from './FoodGuide';

const API=(import.meta as any).env?.VITE_API_URL||'';
type Food={image_url?:string|null;id:string;restaurant_id:string;name:string;restaurant:string;price:number;category:string;vegetarian:boolean;spicy:boolean;orderable?:boolean};
type User={id:string;email:string;role:string};
async function request(path:string,options:RequestInit={}){const token=localStorage.getItem('tomato-token');const response=await fetch(`${API}${path}`,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{}) ,...(options.headers||{})}});const body=await response.json().catch(()=>({}));if(response.status===401&&!path.startsWith('/api/auth/')){
  if(localStorage.getItem('tomato-token')===token){
    localStorage.removeItem('tomato-token');localStorage.removeItem('tomato-user');
    window.dispatchEvent(new Event('tomato-session-expired'));
  }
}if(!response.ok)throw Error(body.error||`Request failed (${response.status})`);return body}
function currentView(): View {
  const hash=window.location.hash.slice(1);
  return hash==='restaurant'||hash==='rider'||hash==='operations'?hash:'customer';
}
function App(){
 const [view,setView]=React.useState<View>(currentView);
 React.useEffect(()=>{const change=()=>{setView(currentView());window.scrollTo({top:0});};window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change)},[]);
 const [foods,setFoods]=React.useState<Food[]>([]),[cart,setCart]=React.useState<Food[]>([]),[query,setQuery]=React.useState(''),[budget,setBudget]=React.useState(''),[role,setRole]=React.useState('CUSTOMER'),[user,setUser]=React.useState<User|null>(()=>{try{return JSON.parse(localStorage.getItem('tomato-user')||'null')}catch{return null}}),[modal,setModal]=React.useState(false),[authMode,setAuthMode]=React.useState<'signin'|'signup'>('signin'),[authMessage,setAuthMessage]=React.useState(''),[email,setEmail]=React.useState(''),[password,setPassword]=React.useState(''),[notice,setNotice]=React.useState(''),[orders,setOrders]=React.useState<any[]>([]),[analytics,setAnalytics]=React.useState<any>(null),[busy,setBusy]=React.useState(false);
 const [category,setCategory]=React.useState('');
 const [filter,setFilter]=React.useState<'all'|'veg'|'nonveg'|'spicy'>('all');
 const [deliveryLocation,setDeliveryLocation]=React.useState<DeliveryAddress|null>(null);
 const [testOrders,setTestOrders]=React.useState<any[]>([]);
 const [dashboardOpen,setDashboardOpen]=React.useState(false),[dashboardError,setDashboardError]=React.useState('');
 const [instructions,setInstructions]=React.useState<Record<string,string>>({}),[coupon,setCoupon]=React.useState(''),[quoteValid,setQuoteValid]=React.useState(false);
 const [scheduledAt,setScheduledAt]=React.useState('');
 const [quote,setQuote]=React.useState<any>(null),[confirmOrder,setConfirmOrder]=React.useState(false),[editingAddress,setEditingAddress]=React.useState(false);
 const handleQuote=React.useCallback((valid:boolean,details?:any)=>{setQuoteValid(valid);setQuote(details||null);},[]);
 const [recovery,setRecovery]=React.useState<'recover'|'verify'|'reset'|null>(()=>{
   const params=new URLSearchParams(window.location.hash.slice(1)),action=params.get('auth');
   return params.get('token')&&(action==='verify'||action==='reset')?action:null;
 });
 const resumeCheckout=React.useRef(false);
 React.useEffect(()=>{
   const expired=()=>{setUser(null);setOrders([]);setTestOrders([]);setConfirmOrder(false);
     setAuthMode('signin');setRole('CUSTOMER');setAuthMessage('Your session expired. Sign in again to continue with your bag.');setModal(true);};
   window.addEventListener('tomato-session-expired',expired);
   return()=>window.removeEventListener('tomato-session-expired',expired);
 },[]);
 const orderAttempt=React.useRef({body:'',key:''});
 const [paymentOrder,setPaymentOrder]=React.useState('');
 const [catalogMode,setCatalogMode]=React.useState<'live'|'preview'>('live');
 const loadMenu=React.useCallback(async()=>{try{const menu=await request('/api/menu');if(menu.length){setFoods(menu);setCatalogMode('live')}else{setFoods(demoFoods);setCatalogMode('preview')}}catch{setFoods(demoFoods);setCatalogMode('preview')}},[]);
 React.useEffect(()=>{void loadMenu()},[loadMenu]);
 async function discover(){
   setCategory('');setBusy(true);
   try {
     const result=await request('/api/ai/search',{method:'POST',body:JSON.stringify({query:query||'popular meals',...(budget?{budget:Number(budget)}:{})})});
     setFoods(result.items);setFilter('all');setNotice(result.items.length+' catalog items match.');
   } catch {
     const catalog:Food[]=await request('/api/menu').catch(()=>demoFoods);
     const text=query.toLowerCase(),term=['biryani','dosa','paneer','chicken','dal','rice','pizza','burger','thali','noodles','cake','samosa','poha'].find(w=>text.includes(w));
     const max=Number(budget)||Number(text.match(/(?:under|below|up to)\s*₹?\s*(\d+)/)?.[1]||0);
     const matches=catalog.filter(f=>(!term||f.name.toLowerCase().includes(term))&&
       (!text.includes('vegetarian')||f.vegetarian)&&(!text.includes('spicy')||f.spicy)&&(!max||Number(f.price)<=max));
     setFoods(matches);setFilter('all');setNotice('Showing '+matches.length+' catalog matches.');
   } finally {setBusy(false);}
 }
 async function submitAuth(){setBusy(true);setAuthMessage('');try{const registering=authMode==='signup';const result=await request(registering?'/api/auth/register':'/api/auth/login',{method:'POST',body:JSON.stringify({email:email.trim().toLowerCase(),password,...(registering?{role}:{})})});if(result.token){localStorage.setItem('tomato-token',result.token);localStorage.setItem('tomato-user',JSON.stringify(result.user));setUser(result.user);setModal(false);setNotice(`Signed in as ${result.user.role.toLowerCase()}.`);
 if(resumeCheckout.current&&result.user.role==='CUSTOMER'){resumeCheckout.current=false;setEditingAddress(!deliveryLocation);setConfirmOrder(true)}}else if(registering){setAuthMode('signin');setPassword('');setAuthMessage(result.verificationRequired?'Account created. Verify your email using the link sent to you.':'Account created. Sign in with your password to continue.')}else{throw Error('Sign-in did not return an account session.')}}catch(e){const message=e instanceof Error?e.message:'Sign-in failed';setAuthMessage(message==='Invalid credentials'?'Email or password did not match. If you are new, create an account below.':message)}finally{setBusy(false)}}
 async function loadDashboard(){if(!user)return;setDashboardError('');setBusy(true);try{if(user.role==='ADMIN')setAnalytics(await request('/api/analytics/summary'));else if(user.role==='CUSTOMER'){const [result,tests]=await Promise.all([request('/api/orders/mine'),request('/api/checkout/test-orders')]);setOrders(result.orders||[]);setTestOrders(tests)}else if(user.role==='RESTAURANT'){const result=await request('/api/restaurant/orders');setOrders(result.orders||[])}else {const result=await request('/api/riders/me/offers');setOrders(result.offers||[])}}catch(e){setDashboardError(e instanceof Error?e.message:'Dashboard request failed')}finally{setBusy(false)}}
 function addFood(food:Food){if(cart.length&&cart[0].restaurant_id!==food.restaurant_id){setNotice('Checkout is limited to one restaurant per order. Finish or clear your current bag first.');return}setCart([...cart,{...food,orderable:catalogMode==='preview'?false:food.orderable}]);if(user?.role==='CUSTOMER')void request('/api/ai/feedback',{method:'POST',body:JSON.stringify({menuItemId:food.id,kind:'ADD'})}).catch(()=>{});}
 const testCheckout=cart.length>0&&cart.every(f=>f.orderable===false&&f.restaurant_id==='8e50a3f0-2500-4000-8000-000000000001');
 async function checkout(){
   if(!user){resumeCheckout.current=true;setRole('CUSTOMER');setAuthMode('signin');setAuthMessage('Sign in to continue checkout. Your bag is saved on this page.');setModal(true);return;}
   if(!cart.length||!deliveryLocation||!quoteValid)return;
   const counts=new Map<string,number>();cart.forEach(i=>counts.set(i.id,(counts.get(i.id)||0)+1));
   const items=Array.from(counts,([menuItemId,quantity])=>({menuItemId,quantity,instructions:instructions[menuItemId]||''}));
   const body=JSON.stringify({restaurantId:cart[0].restaurant_id,items,...deliveryLocation,coupon:coupon||undefined,...(!testCheckout&&scheduledAt?{scheduledAt}:{})});
   if(orderAttempt.current.body!==body)orderAttempt.current={body,key:crypto.randomUUID()};
   try {
     const result=await request(testCheckout?'/api/checkout/test-order':'/api/orders',{method:'POST',headers:{'Idempotency-Key':orderAttempt.current.key},body});
     if(result.testOrder)setNotice('Test order created. No payment or delivery was started. Reference '+result.id.slice(0,8));else if(result.localDemoPayment)setNotice('Local test order created.');else {setPaymentOrder(result.id);window.setTimeout(()=>document.getElementById('payment-panel')?.scrollIntoView({behavior:'smooth',block:'center'}),100);}
     setCart([]);setInstructions({});setCoupon('');setScheduledAt('');orderAttempt.current={body:'',key:''};void loadDashboard();
   }catch(e){setNotice(e instanceof Error?e.message:'Checkout failed');}
 }
 function openDashboard(){
   if(user?.role==='RESTAURANT'){window.location.hash='restaurant';return;}
   if(user?.role==='RIDER'){window.location.hash='rider';return;}
   if(user?.role==='ADMIN'){window.location.hash='operations';return;}
   setDashboardOpen(true);void loadDashboard();
   window.setTimeout(()=>document.getElementById('customer-dashboard')?.scrollIntoView({behavior:'smooth',block:'nearest'}),50);
 }
 function logout(){setDashboardOpen(false);setTestOrders([]);localStorage.removeItem('tomato-token');localStorage.removeItem('tomato-user');setUser(null);setOrders([]);setAnalytics(null)}
 const visibleFoods=foods.filter(f=>(!category||f.name.toLowerCase().includes(category.toLowerCase())||f.restaurant.toLowerCase().includes(category.toLowerCase())||(category==='Breakfast'&&f.category==='Breakfast'))&&(filter==='all'||(filter==='veg'&&f.vegetarian)||(filter==='nonveg'&&!f.vegetarian)||(filter==='spicy'&&f.spicy))&&(!budget||Number(f.price)<=Number(budget)));
 const roleName='Customer';
 const openWorkspaceSignIn=()=>{setRole(view==='restaurant'?'RESTAURANT':view==='rider'?'RIDER':view==='operations'?'ADMIN':'CUSTOMER');setAuthMode('signin');setAuthMessage('');setModal(true)};
 React.useEffect(()=>{setOrders([]);setAnalytics(null);const expected=view==='restaurant'?'RESTAURANT':view==='rider'?'RIDER':view==='operations'?'ADMIN':null;if(expected&&user?.role===expected)void loadDashboard()},[view,user]);
 const policy=new URLSearchParams(window.location.search).get('policy');
 if(policy&&Object.prototype.hasOwnProperty.call(policyLinks,policy))return <PolicyPage api={request} policy={policy}/>;
 return <><header><a className="brand" href="#home"><span className="brand-mark">t</span> tomato<span>live</span></a><nav aria-label="Main navigation">{([['customer','Order food','#home'],['restaurant','Restaurant','#restaurant'],['rider','Rider','#rider'],['operations','Operations','#operations']] as const).map(([v,label,href])=><a key={v} href={href} className={view===v?'nav-active':''} aria-current={view===v?'page':undefined}>{label}</a>)}</nav><div className="account"><ThemeSwitch/><OrderAlerts api={request} enabled={user?.role==='CUSTOMER'} onOrders={openDashboard}/>{view==='customer'&&<LocationPicker api={request} enabled={user?.role==='CUSTOMER'} value={deliveryLocation} onChange={setDeliveryLocation}/>}{user?<><span className="user-chip">{user.email}</span><button className="outline" onClick={logout}>Sign out</button></>:<button className="outline" onClick={()=>setModal(true)}>Sign in</button>}<button className="cart-button" onClick={()=>{if(view!=='customer'){window.location.hash='home';setTimeout(()=>document.getElementById('cart')?.scrollIntoView({behavior:'smooth'}),50)}else document.getElementById('cart')?.scrollIntoView({behavior:'smooth'})}}>Bag <b>{cart.length}</b></button></div></header>
 <main id="home">{view==='customer'?<><Discovery foodNames={foods.flatMap(f=>[f.name,f.restaurant])} query={query} onQuery={setQuery} onSearch={()=>{void discover();document.getElementById('delivery-menu')?.scrollIntoView({behavior:'smooth'})}} budget={budget} onBudget={setBudget} filter={filter} onFilter={v=>{setFilter(v);setCategory('');setQuery('');void loadMenu();document.getElementById('delivery-menu')?.scrollIntoView({behavior:'smooth'})}} onCategory={v=>{setCategory(v);setFilter('all');setQuery('');void loadMenu();document.getElementById('delivery-menu')?.scrollIntoView({behavior:'smooth'})}}/>
 <FoodGuide api={request} onAdd={addFood}/>
 <RestaurantExplorer api={request} customer={user?.role==='CUSTOMER'} onSignIn={()=>{setRole('CUSTOMER');setAuthMode('signin');setModal(true)}} onAdd={addFood}/>
 <section id="delivery-menu" className="menu-area"><div className="menu-head"><div><div className="eyebrow">THE NEIGHBORHOOD TABLE</div><h2>{category ? category+' dishes' : 'Food delivery in Bhopal'}</h2><p>Browse the current menu from connected kitchens.</p></div></div>{catalogMode==='preview'&&<div className="catalog-preview-notice" role="status">Showing a sample menu. Ordering is unavailable until the live service is connected. <button className="outline" onClick={()=>void loadMenu()}>Retry live menu</button></div>}{visibleFoods.length?<div className="food-grid">{visibleFoods.map((f,i)=><article className="food-card" key={f.id}><div className={`food-photo tone-${i%4}`}>{f.image_url?<img src={f.image_url} alt={f.name} loading="lazy"/>:<span className="photo-placeholder">Photo unavailable</span>}<button className="add" aria-label={`Add ${f.name}`} onClick={()=>addFood(f)}>+</button><small>{f.vegetarian?'VEG':'NON VEG'}</small></div><div className="food-info"><div><small>{f.restaurant}</small><h3>{f.name}</h3><span>{f.category||'Made fresh'}{f.spicy?' · 🌶':''}</span>{(catalogMode==='preview'||f.orderable===false)&&<span className="availability-note">Ordering unavailable</span>}</div><b>₹{Number(f.price).toFixed(0)}</b></div></article>)}</div>:<div className="empty"><span>🍽️</span><h3>Good things are cooking.</h3><p>{notice||'Menu items from connected restaurants will appear here.'}</p><button onClick={loadMenu}>Refresh menu</button></div>}</section>
 {user?.role==='CUSTOMER'&&<PersonalPicks api={request} onAdd={addFood}/>}
 {user?.role==='CUSTOMER'&&<AIWorkspace api={request} role="CUSTOMER" onAdd={addFood}/>}
<section className="lower-grid"><div className="dashboard panel"><div className="eyebrow">YOUR TOMATO LIVE</div><h2>{roleName} <em>space.</em></h2><p>{role==='CUSTOMER'?'Your orders, all in one place.':role==='ADMIN'?'A live view of city operations.':role==='RIDER'?'Offers and delivery activity.':'Incoming kitchen orders.'}</p>{user?<button className="primary" onClick={openDashboard}>{busy?'Loading…':'Open dashboard →'}</button>:<button className="primary" onClick={()=>setModal(true)}>Sign in to continue →</button>}{analytics&&<div className="stats"><div><b>{analytics.orders_today}</b><small>ORDERS TODAY</small></div><div><b>{analytics.active_orders}</b><small>ACTIVE ORDERS</small></div><div><b>{analytics.completed_orders}</b><small>DELIVERED</small></div></div>}{user?.role==='CUSTOMER'&&dashboardOpen&&<section id="customer-dashboard" className="dashboard-history">
 <div className="workflow-head"><h3>Order history</h3><button className="outline" disabled={busy} onClick={()=>void loadDashboard()}>{busy?'Loading…':'Refresh'}</button></div>
 {dashboardError?<p role="status">{dashboardError}</p>:busy?<p>Loading your orders…</p>:orders.length?
 <CustomerTracking api={request} orders={orders} onRefresh={()=>void loadDashboard()} onReorder={(items)=>{
    if(cart.length&&cart[0].restaurant_id!==items[0].restaurant_id){setNotice('Clear your current bag before reordering from another restaurant.');return;}
    setCart(old=>[...old,...items.flatMap((f:any)=>Array.from({length:Math.min(20,Number(f.quantity))},()=>f))]);setNotice('Available dishes added to your bag.');
  }}/>:<p>No real orders yet.</p>}
 {!busy&&!dashboardError&&<div className="test-history"><h3>Test order history</h3>
 {testOrders.length?testOrders.map(o=><article className="workflow-card" key={o.id}>
 <b>Test order #{o.id.slice(0,8).toUpperCase()} · ₹{Number(o.total).toFixed(2)}</b>
 <p>{o.items?.map((i:any)=>i.quantity+' × '+i.name).join(', ')}</p>
 <p>{o.delivery_address} · {new Date(o.created_at).toLocaleString()}</p>
 <small>Test only · No payment or delivery</small></article>):<p>No test orders yet.</p>}</div>}
 <SupportTickets api={request}/>
 </section>}</div><div id="cart" className="cart panel"><div className="eyebrow">YOUR BAG · {cart.length} ITEMS</div><h2>A little <em>something.</em></h2><CartDetails api={request} enabled={user?.role==='CUSTOMER'} cart={cart} setCart={setCart}
 address={deliveryLocation} setAddress={setDeliveryLocation} instructions={instructions} setInstructions={setInstructions}
 coupon={coupon} setCoupon={setCoupon} onQuote={handleQuote} scheduledAt={scheduledAt} setScheduledAt={setScheduledAt}/>
 {paymentOrder&&<PaymentPanel key={paymentOrder} api={request} id={paymentOrder} autoStart/>}
 <button className="primary full" disabled={!cart.length} onClick={()=>{if(user?.role==='CUSTOMER'){setEditingAddress(!deliveryLocation);setConfirmOrder(true);}else if(user){setNotice('Sign in with a customer account to check out.');}else void checkout();}}>{user?.role==='CUSTOMER'?(testCheckout?'Continue to test checkout':'Continue to checkout'):'Sign in to checkout'} <span>→</span></button><small className="secure">Secure checkout · Order updates in real time</small></div></section></>:<Portal api={request} view={view} user={user} orders={orders} analytics={analytics} busy={busy} onSignIn={openWorkspaceSignIn} onRegister={()=>{setRole(view==='restaurant'?'RESTAURANT':'RIDER');setAuthMode('signup');setAuthMessage('');setModal(true)}} onRefresh={()=>void loadDashboard()}/>}<SiteFooter/></main>
 {view==='customer'&&<>{cart.length>0&&<button className="sticky-bag" onClick={()=>document.getElementById('cart')?.scrollIntoView({behavior:'smooth'})}>View bag · {cart.length} items <b>₹{cart.reduce((s,f)=>s+Number(f.price),0).toFixed(0)} →</b></button>}
 <MobileCustomerNav onBag={()=>document.getElementById('cart')?.scrollIntoView({behavior:'smooth'})}
 onOrders={()=>{if(user?.role==='CUSTOMER')openDashboard();else{setRole('CUSTOMER');setAuthMode('signin');setModal(true)}}}
 onSaved={()=>{if(user?.role==='CUSTOMER'){window.dispatchEvent(new Event('tomato-show-saved'));document.getElementById('restaurant-explorer')?.scrollIntoView({behavior:'smooth'})}else{setRole('CUSTOMER');setAuthMode('signin');setModal(true)}}}/></>}
 {confirmOrder&&<div className="overlay"><div className="auth-card"><h2>Confirm order</h2>
 {scheduledAt&&!testCheckout&&<p>Requested delivery · {new Date(scheduledAt).toLocaleString()}</p>}
 <p>{deliveryLocation?'Deliver to '+deliveryLocation.address:'Add a delivery address and map pin to continue.'}</p>
 {deliveryLocation&&!editingAddress&&<button className="outline" onClick={()=>setEditingAddress(true)}>Edit address</button>}
 {editingAddress&&<AddressBook api={request} enabled={true} value={deliveryLocation} onChange={setDeliveryLocation}/>}
 {quote?.error&&<p role="status" className="workflow-error">{quote.error}</p>}
 {quoteValid?<div className="checkout-totals checkout-review">
   <div><span>Subtotal</span><b>₹{Number(quote?.subtotal||0).toFixed(2)}</b></div>
   <div><span>Delivery fee</span><b>₹{Number(quote?.deliveryFee||0).toFixed(2)}</b></div>
   <div><span>Tax</span><b>₹{Number(quote?.tax||0).toFixed(2)}</b></div>
   <div><span>Discount</span><b>−₹{Number(quote?.discount||0).toFixed(2)}</b></div>
   <div className="total"><span>Total</span><b>₹{Number(quote?.total||0).toFixed(2)}</b></div>
 </div>:!quote?.error&&<p>{deliveryLocation?'Checking checkout availability…':'Complete the delivery address first.'}</p>}
 {quote&&!quote.error&&quote.paymentsAvailable===false&&<p role="status">Online payments are currently unavailable.</p>}
 <p>{testCheckout?'This is a test order. No payment or delivery will take place.':'Payment will be completed through Razorpay before the restaurant accepts your order.'}</p>
 <button className="primary full" disabled={!quoteValid} onClick={()=>{setConfirmOrder(false);void checkout();}}>{testCheckout?'Place test order':'Place order and continue to payment'}</button>
 <button className="outline" onClick={()=>setConfirmOrder(false)}>Back to bag</button></div></div>}
 {recovery&&<AccountRecovery key={recovery} api={request} mode={recovery} onClose={()=>{setRecovery(null);window.history.replaceState(null,'',window.location.pathname+window.location.search+'#home');setAuthMode('signin');setModal(true)}}/>}
 {notice&&<div className="toast"  onClick={()=>setNotice('')}>{notice}<button>×</button></div>}{modal&&<div className="overlay" onClick={()=>setModal(false)}><div className="auth-card" onClick={e=>e.stopPropagation()}><button className="close" aria-label="Close sign in" onClick={()=>{resumeCheckout.current=false;setModal(false)}}>×</button><div className="brand"><span className="brand-mark">t</span> tomato<span>live</span></div><h2>{authMode==='signup'?<>Create your account on the <em>good side.</em></>:<>Welcome to the <em>good side.</em></>}</h2><p>{authMode==='signup'?'Join Tomato Live to order and follow your delivery.':'Sign in to order and follow your delivery.'}</p><form onSubmit={e=>{e.preventDefault();void submitAuth()}}><label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label><label>Password<input type="password" autoComplete={authMode==='signup'?'new-password':'current-password'} minLength={10} required value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 10 characters"/></label><label>Account type<select value={role} onChange={e=>setRole(e.target.value)}><option value="CUSTOMER">Customer</option>{authMode==='signin'&&<option value="ADMIN">Administrator</option>}<option value="RESTAURANT">Restaurant</option><option value="RIDER">Rider</option></select></label><button className="primary full" disabled={busy}>{busy?(authMode==='signup'?'Creating account…':'Signing in…'):(authMode==='signup'?'Create account':'Sign in')}</button></form>{authMode==='signin'&&<button className="register-link" onClick={()=>{setModal(false);setRecovery('recover')}}>Forgot password or resend verification?</button>}
 {authMessage&&<p className="auth-message"  role="status">{authMessage}</p>}<button className="register-link" onClick={()=>{setAuthMode(authMode==='signin'?'signup':'signin');if(role==='ADMIN')setRole('CUSTOMER');setAuthMessage('')}}>{authMode==='signin'?'New here? Create an account':'Already have an account? Sign in'}</button></div></div>}</>;
}
createRoot(document.getElementById('root')!).render(<App/>);







