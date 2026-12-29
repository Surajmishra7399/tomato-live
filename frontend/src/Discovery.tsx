import React from 'react';
import './discovery.css';

export const categories = [
  {name:'Biryani', photo:'chicken-biryani-plated.jpg'},
  {name:'Pizza', photo:'pizza.jpg'},
  {name:'Chicken', photo:'butter-chicken.jpg'},
  {name:'Cheeseburger', photo:'cheeseburger.jpg'},
  {name:'Thali', photo:'vegetarian-thali.jpg'},
  {name:'Noodles', photo:'hakka-noodles.jpg'},
  {name:'Paneer', photo:'paneer-tikka.jpg'},
  {name:'Dosa', photo:'masala-dosa.jpg'},
  {name:'Dal', photo:'dal-tadka-plated.jpg'},
  {name:'Breakfast', photo:'poha.jpg'},
];
const places = [
  {name:'Manohar Dairy & Restaurant', type:'Vegetarian · Sweets', photo:'manohar', url:'https://www.manohardairy.com/'},
  {name:'Sagar Gaire', type:'Fast food · Indian', photo:'sagar', url:'https://sagargairefastfoodcorner.com/'},
  {name:'Naveen’s Bapu Ki Kutia', type:'North Indian · Vegetarian', photo:'bapu', url:'https://www.nbkkfoods.com/'},
  {name:'Shahnama', type:'Bhopali · Multi cuisine', photo:'shahnama', url:'https://www.jehannuma.com/palace-bhopal/dining/shahnama-all-day-dining.html'},
  {name:'Under the Mango Tree', type:'Indian · Barbecue', photo:'mango', url:'https://www.jehannuma.com/palace-bhopal/dining/under-the-mango-tree-indian-barbeque.html'},
  {name:'The Coriander Leaf', type:'Fine dining · Regional', photo:'coriander', url:'https://www.jehannuma.com/retreat-bhopal/dining/the-coriander-leaf.html'},
];

export function Discovery({query,onQuery,onSearch,onCategory,filter,onFilter,budget,onBudget,foodNames}: {
  query:string; onQuery:(s:string)=>void; onSearch:()=>void; onCategory:(s:string)=>void;
  filter:string; onFilter:(s:'all'|'veg'|'nonveg'|'spicy')=>void; budget:string; onBudget:(s:string)=>void; foodNames:string[];
}) {
  const [suggest,setSuggest]=React.useState(false);
  const matches=Array.from(new Set([...foodNames,...categories.map(c=>c.name)])).filter(n=>query.trim()&&n.toLowerCase().includes(query.trim().toLowerCase())).slice(0,6);
  const [collection,setCollection]=React.useState('All places');
  const groups:Record<string,string[]>={'Cafes & sweets':['Manohar Dairy & Restaurant'],'Indian favourites':['Sagar Gaire','Naveen’s Bapu Ki Kutia','Under the Mango Tree'],'Fine dining':['Shahnama','The Coriander Leaf']};
  return <>
    <section className="discover-top">
      <div className="discover-wrap">
        <div className="discover-crumb">Home <span>/</span> India <span>/</span> Bhopal</div>
        <div className="discover-title"><div><div className="eyebrow">TOMATO LIVE · BHOPAL</div><h1>Explore food near you</h1><p>Discover dishes and local restaurants.</p></div>
          <div className="search-suggestions"><form className="discover-search" onSubmit={e=>{e.preventDefault();setSuggest(false);onSearch()}}><input aria-label="Search food" placeholder="Search dishes or cuisines" value={query} onFocus={()=>setSuggest(true)} onBlur={()=>setSuggest(false)} onChange={e=>{onQuery(e.target.value);setSuggest(true)}}/><button>Search</button></form>
            {suggest&&matches.length>0&&<div className="suggestion-list">{matches.map(n=><button key={n} onMouseDown={e=>e.preventDefault()} onClick={()=>{setSuggest(false);onCategory(n)}}>{n}</button>)}</div>}
          </div>
        </div>
        <div className="discover-tabs"><button className="selected" onClick={()=>document.getElementById('delivery-menu')?.scrollIntoView({behavior:'smooth'})}>Delivery</button><button onClick={()=>document.getElementById('local-places')?.scrollIntoView({behavior:'smooth'})}>Dining guide</button></div>
      </div>
    </section>
    <div className="discover-wrap discover-filters">
      <label className="price-filter">Max price ₹ <input type="number" min="1" placeholder="Any" value={budget} onChange={e=>onBudget(e.target.value)}/></label>
      {([['all','All dishes'],['veg','Pure Veg'],['nonveg','Non Veg'],['spicy','Spicy']] as const).map(([v,label])=><button key={v} aria-pressed={filter===v} onClick={()=>onFilter(v)}>{label}</button>)}
    </div>
    <section className="inspiration"><div className="discover-wrap"><h2>Inspiration for your first order</h2>
      <div className="category-strip">{categories.map(c=><button key={c.name} onClick={()=>onCategory(c.name)}><img src={'/food/'+c.photo} alt=""/><span>{c.name}</span></button>)}</div>
    </div></section>
    <section id="local-places" className="discover-wrap local-places"><h2>Explore Bhopal restaurants</h2><p>Local dining guide · Visit each restaurant’s website for details. Photos are illustrative.</p>
      <div className="collection-grid">{Object.entries(groups).map(([name,names])=><button key={name} onClick={()=>setCollection(collection===name?'All places':name)} aria-pressed={collection===name} style={{backgroundImage:`linear-gradient(transparent 30%, #19120bcc), url(/venues/${places.find(p=>p.name===names[0])?.photo}.jpg)`}}><b>{name}</b><small>{names.length} {names.length===1?'place':'places'} →</small></button>)}</div>
      {collection!=='All places'&&<button className="collection-reset" onClick={()=>setCollection('All places')}>Show all places ×</button>}
      <div className="place-strip">{places.filter(p=>collection==='All places'||groups[collection]?.includes(p.name)).map(p=><a key={p.name} href={p.url} target="_blank" rel="noreferrer"><img src={'/venues/'+p.photo+'.jpg'} alt="" loading="lazy"/><b>{p.name}</b><small>{p.type} ↗</small></a>)}</div>
    </section>
  </>;
}
