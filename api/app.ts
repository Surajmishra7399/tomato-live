import app from '../backend/src/index.js';

export default function handler(req:any,res:any){
  const path=String(req.query.path||'');
  if(!/^(ai|restaurant|checkout|orders|payments|riders|admin|catalog|engagement|partners|account|public)\/[a-zA-Z0-9_/-]+$/.test(path)){res.status(404).end();return;}
  const query=new URLSearchParams();
  for(const [key,value] of Object.entries(req.query||{})){
    if(key!=='path'&&typeof value==='string')query.set(key,value);
  }
  req.url='/api/'+path+(query.size?'?'+query.toString():'');
  return app(req,res);
}
