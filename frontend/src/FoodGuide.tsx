import React from 'react';
import './food-guide.css';

type Dish = {id:string; restaurant_id:string; name:string; restaurant:string; price:number|string; category:string; vegetarian:boolean; spicy:boolean; image_url?:string|null; orderable?:boolean};
type Message = {question:string; items?:Dish[]; error?:string};
const prompts = ['Veg biryani under 250', 'Spicy chicken for lunch', 'Pizza under 300', 'Vegetarian dinner'];

export function FoodGuide({api,onAdd}:{api:(path:string,options?:RequestInit)=>Promise<any>;onAdd:(dish:Omit<Dish,'price'>&{price:number})=>void}) {
  const [open,setOpen]=React.useState(false);
  const [input,setInput]=React.useState('');
  const [messages,setMessages]=React.useState<Message[]>([]);
  const [loading,setLoading]=React.useState(false);
  const end=React.useRef<HTMLDivElement>(null);
  React.useEffect(()=>{if(open&&messages.length)end.current?.scrollIntoView({behavior:'smooth',block:'nearest'});},[messages,loading,open]);
  async function ask(value:string) {
    const question=value.trim();
    if(!question||loading)return;
    setInput('');
    setMessages(m=>[...m,{question}].slice(-8));
    setLoading(true);
    try {
      const result=await api('/api/ai/search',{method:'POST',body:JSON.stringify({query:question})});
      setMessages(m=>m.map((entry,i)=>i===m.length-1?{question,items:(result.items||[]).slice(0,5)}:entry));
    } catch {
      setMessages(m=>m.map((entry,i)=>i===m.length-1?{question,error:'The menu is unavailable right now. Please try again.'}:entry));
    } finally {setLoading(false);}
  }
  return <section className="food-guide" aria-label="Smart food guide">
    <div className="guide-heading"><div className="guide-icon" aria-hidden="true">✦</div><div><div className="eyebrow">FOOD GUIDE</div><h2>Find a meal with a question</h2><p>Explore the menu by dish, dietary preference or budget.</p></div>
      <button className="outline guide-toggle" aria-expanded={open} aria-controls="guide-chat" onClick={()=>setOpen(!open)}>{open?'Close guide':'Open food guide'}</button></div>
    {open&&<div id="guide-chat" className="guide-chat">
      <p className="guide-disclaimer">Suggestions are matched from the available catalog. Try a new question to change your preferences.</p>
      <div className="guide-prompts">{prompts.map(p=><button key={p} disabled={loading} onClick={()=>void ask(p)}>{p}</button>)}</div>
      <div className="guide-messages" aria-live="polite">{messages.map((m,i)=><div className="guide-message" key={i}>
        <div className="guide-question">{m.question}</div>
        {m.error?<p role="alert">{m.error}</p>:m.items?<><p>{m.items.length?'Here are matching dishes':'No matching dishes found. Try a different dish or a higher budget.'}</p>
          {m.items.map(d=><div className="guide-dish" key={d.id}>{d.image_url&&<img src={d.image_url} alt="" loading="lazy"/>}<div><strong>{d.name}</strong><small>{d.restaurant} · ₹{Number(d.price).toFixed(0)}</small></div><button className="outline" disabled={d.orderable===false} onClick={()=>onAdd({...d,price:Number(d.price)})}>{d.orderable===false?'Unavailable':'Add'}</button></div>)}</>:<p>Searching the menu…</p>}
      </div>)}<div ref={end}/></div>
      <form className="guide-form" onSubmit={e=>{e.preventDefault();void ask(input);}}><input aria-label="Ask the food guide" placeholder="Try: vegetarian thali under 250" maxLength={300} value={input} onChange={e=>setInput(e.target.value)}/><button className="primary" disabled={loading||!input.trim()}>Find meals</button></form>
    </div>}
  </section>;
}
