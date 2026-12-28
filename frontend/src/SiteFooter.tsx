import React from 'react';
import { policyLinks } from './PolicyPage';

const groups=[
  {title:'Tomato Live',keys:['about','contact','delivery']},
  {title:'Customer help',keys:['support','faq','grievance','deletion']},
  {title:'Policies',keys:['privacy','terms','refunds','cookies','security']}
];

export function SiteFooter(){
  return <footer className="site-footer">
    <div className="site-footer-inner">
      <div className="footer-intro">
        <a className="brand" href="/#home"><span className="brand-mark">t</span> tomato<span>live</span></a>
        <p>Food discovery and delivery in Bhopal.</p>
      </div>
      {groups.map(group=><div className="footer-group" key={group.title}>
        <h2>{group.title}</h2>
        {group.keys.map(key=><a key={key} href={'/?policy='+key}>{policyLinks[key]}</a>)}
      </div>)}
    </div>
    <div className="footer-bottom"><span>Tomato Live · Bhopal</span><a href="/food/credits.html">Photo credits</a></div>
  </footer>;
}
