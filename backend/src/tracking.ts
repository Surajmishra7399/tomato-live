import type { Request, Response, NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { orderEvidence } from './ai-data.js';

const progress:Record<string,number>={PLACED:0,ACCEPTED:15,PREPARING:30,READY:45,ASSIGNED:60,PICKED_UP:80,DELIVERED:100,CANCELLED:0};
export function trackingStream(pool:Pool) {
  return (req:Request,res:Response,next:NextFunction)=>{
    void (async()=>{
      const id=z.string().uuid().safeParse(req.params.id);
      if(!id.success){res.status(400).json({error:'Invalid order'});return;}
      const actor=(req as any).user;
      const initial=await orderEvidence(pool,id.data,actor);
      if(!initial){res.status(404).json({error:'Order not found'});return;}
      res.set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
      res.flushHeaders();
      let closed=false,pending=false;
      const send=(o:NonNullable<typeof initial>)=>{
        res.write('event: tracking\ndata: '+JSON.stringify({id:o.id,restaurant:o.restaurant,status:o.status,latitude:o.rider_latitude,
          longitude:o.rider_longitude,location_fresh:o.location_fresh,timestamp:new Date().toISOString(),
          last_seen_at:o.last_seen_at,eta:o.eta,progress:progress[o.status]??0,
          pickup:{latitude:o.restaurant_latitude,longitude:o.restaurant_longitude},
          dropoff:{latitude:o.customer_latitude,longitude:o.customer_longitude}})+'\n\n');
        if(['DELIVERED','CANCELLED'].includes(o.status)){closed=true;clearInterval(timer);res.end();}
      };
      const timer=setInterval(()=>{
        if(closed||pending)return;
        pending=true;
        void orderEvidence(pool,id.data,actor).then(o=>{if(!closed&&o)send(o);else if(!closed){closed=true;clearInterval(timer);res.end();}})
          .catch(()=>{closed=true;clearInterval(timer);res.end();}).finally(()=>{pending=false;});
      },4000);
      req.on('close',()=>{closed=true;clearInterval(timer);});
      send(initial);
    })().catch(next);
  };
}
