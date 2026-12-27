import { readFile } from 'node:fs/promises';
import { Router } from 'express';
export function publicPolicyRouter(){
  const r=Router();
  r.get('/policies',async(_req,res,next)=>{
    try{
      const p=JSON.parse(await readFile(new URL('../../config/policies.json',import.meta.url),'utf8'));
      const required=['effectiveDate','legalName','businessAddress','supportEmail','grievanceContact','privacy','terms','refunds'];
      if(p.approvedForPublication!==true||required.some(k=>typeof p[k]!=='string'||!p[k].trim()))
        return res.status(503).json({error:'Business policies are awaiting publication'});
      return res.json(p);
    }catch(e){next(e);}
  });
  return r;
}
