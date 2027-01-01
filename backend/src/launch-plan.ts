import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

export const launchFields = {
  registration: ['status','jurisdiction'],
  business: ['legalName','businessAddress'],
  payments: ['provider','activationStatus'],
  email: ['sendingDomain','verificationStatus'],
  restaurants: ['partnerNames','onboardingStatus'],
  riders: ['onboardingStatus','verificationProcess'],
  delivery: ['areas','feeRules'],
  menu: ['catalogStatus','photoRights'],
  policies: ['reviewStatus','reviewDate'],
  budget: ['monthlyBudget','currency']
} as const;
const keys=Object.keys(launchFields) as (keyof typeof launchFields)[];
const input=z.object({step:z.enum(keys as [typeof keys[number],...typeof keys[number][]]),
  state:z.enum(['pending','in_progress','recorded']),values:z.record(z.string(),z.string().trim().max(1000))});

export function launchPlanRouter(pool:Pool){
  const router=Router();
  router.get('/',async(_req:Request,res:Response,next:NextFunction)=>{
    try{
      const q=await pool.query(`SELECT DISTINCT ON (details->>'step') details,created_at
        FROM audit_events WHERE action='LAUNCH_PLAN_UPDATE'
        ORDER BY details->>'step',id DESC`);
      return res.json(q.rows.map(r=>({...r.details,updatedAt:r.created_at})));
    }catch(e){next(e);}
  });
  router.put('/',async(req:Request,res:Response,next:NextFunction)=>{
    try{
      const parsed=input.safeParse(req.body);
      if(!parsed.success)return res.status(400).json({error:'Invalid launch plan entry'});
      const {step,state,values}=parsed.data;
      const allowed=launchFields[step] as readonly string[];
      if(Object.keys(values).some(k=>!allowed.includes(k))||
        (state==='recorded'&&allowed.some(k=>!values[k]?.trim())))
        return res.status(400).json({error:'Complete the fields before marking this step recorded'});
      const clean=Object.fromEntries(allowed.map(k=>[k,values[k]||'']));
      await pool.query('INSERT INTO audit_events(actor_id,action,details) VALUES($1,$2,$3)',
        [(req as any).user.id,'LAUNCH_PLAN_UPDATE',JSON.stringify({step,state,values:clean})]);
      return res.json({step,state,values:clean});
    }catch(e){next(e);}
  });
  return router;
}
