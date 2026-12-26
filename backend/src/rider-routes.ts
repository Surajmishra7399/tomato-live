import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { respondToOffer } from './dispatch.js';
import { enqueueDispatch } from './dispatch-queue.js';
import { kickVercelDispatch } from './vercel-dispatch.js';

const coordinates=z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)});
const uuid=z.string().uuid();
const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req,res).catch(next)};
const userId=(req:Request)=>(req as any).user.id as string;

async function saveLocation(pool:Pool, user:string, rider:string|undefined, lat:number, lng:number, online=false) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const result=await client.query(`UPDATE riders SET latitude=$3,longitude=$4,last_seen_at=now()
      ${online?',is_online=true':''} WHERE user_id=$1 AND ($2::uuid IS NULL OR id=$2)
      ${online?'':'AND is_online'} RETURNING id,is_online,capacity,last_seen_at`,[user,rider||null,lat,lng]);
    if (!result.rowCount) { await client.query('ROLLBACK'); return null; }
    await client.query('INSERT INTO rider_locations(rider_id,latitude,longitude) VALUES($1,$2,$3)',[result.rows[0].id,lat,lng]);
    await client.query('COMMIT');
    kickVercelDispatch(pool,true);
    return result.rows[0];
  } catch(error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export function riderRouter(pool:Pool) {
  const router=Router();
  router.get('/me/insights',wrap(async(req,res)=>{
    const result=await pool.query(`SELECT
      (SELECT count(*)::int FROM assignments a WHERE a.rider_id=r.id AND a.state='COMPLETED') AS completed,
      (SELECT count(*)::int FROM assignments a WHERE a.rider_id=r.id AND a.state='ACCEPTED') AS active,
      (SELECT avg(extract(epoch FROM (e.occurred_at-a.accepted_at))/60) FROM assignments a
        JOIN order_events e ON e.order_id=a.order_id AND e.status='DELIVERED'
        WHERE a.rider_id=r.id AND a.state='COMPLETED') AS average_minutes,
      (SELECT count(*)::int FROM delivery_offers d WHERE d.rider_id=r.id AND d.status='ACCEPTED') AS accepted_offers,
      (SELECT count(*)::int FROM delivery_offers d WHERE d.rider_id=r.id AND d.status IN ('ACCEPTED','REJECTED','EXPIRED')) AS closed_offers,
      (SELECT coalesce(sum(e.amount_cents),0) FROM rider_earnings e JOIN assignments a ON a.order_id=e.order_id WHERE a.rider_id=r.id) AS earnings_cents
      FROM riders r WHERE r.user_id=$1`,[userId(req)]);
    return result.rowCount?res.json(result.rows[0]):res.status(404).json({error:'Rider not found'});
  }));
  router.get('/me/history',wrap(async(req,res)=>{
    const history=await pool.query(`SELECT o.id,o.status,o.total_cents,o.updated_at,r.name AS restaurant
      FROM assignments a JOIN riders rd ON rd.id=a.rider_id JOIN orders o ON o.id=a.order_id
      JOIN restaurants r ON r.id=o.restaurant_id WHERE rd.user_id=$1 AND a.state='COMPLETED'
      ORDER BY o.updated_at DESC LIMIT 50`,[userId(req)]);
    res.json({deliveries:history.rows});
  }));
  router.get('/me',wrap(async(req,res)=>{
    const profile=await pool.query(`SELECT id,capacity,is_online AND last_seen_at>now()-interval '60 seconds' AS online,
      latitude,longitude,last_seen_at FROM riders WHERE user_id=$1`,[userId(req)]);
    if (!profile.rowCount) return res.status(404).json({error:'Rider profile not found'});
    const rider=profile.rows[0];
    const [offers,deliveries]=await Promise.all([
      pool.query(`SELECT d.id AS offer_id,d.order_id,d.expires_at,r.name AS restaurant
        FROM delivery_offers d JOIN orders o ON o.id=d.order_id JOIN restaurants r ON r.id=o.restaurant_id
        WHERE d.rider_id=$1 AND d.status='PENDING' AND d.expires_at>now() ORDER BY d.expires_at`,[rider.id]),
      pool.query(`SELECT o.id,o.status,r.name AS restaurant,r.latitude AS pickup_latitude,r.longitude AS pickup_longitude,
        o.customer_latitude,o.customer_longitude FROM assignments a JOIN orders o ON o.id=a.order_id
        JOIN restaurants r ON r.id=o.restaurant_id WHERE a.rider_id=$1 AND a.state='ACCEPTED' ORDER BY o.created_at`,[rider.id]),
    ]);
    res.json({rider,offers:offers.rows,deliveries:deliveries.rows});
  }));
  router.post('/me/availability',wrap(async(req,res)=>{
    const p=z.object({online:z.boolean(),latitude:z.number().min(-90).max(90).optional(),longitude:z.number().min(-180).max(180).optional()}).safeParse(req.body);
    if (!p.success || (p.data.online && (p.data.latitude==null || p.data.longitude==null))) return res.status(400).json({error:'Coordinates are required to go online'});
    if (p.data.online) {
      const rider=await saveLocation(pool,userId(req),undefined,p.data.latitude!,p.data.longitude!,true);
      return rider?res.json(rider):res.status(404).json({error:'Rider profile not found'});
    }
    const result=await pool.query('UPDATE riders SET is_online=false WHERE user_id=$1 RETURNING id,is_online,capacity,last_seen_at',[userId(req)]);
    return result.rowCount?res.json(result.rows[0]):res.status(404).json({error:'Rider profile not found'});
  }));
  router.post('/:id/location',wrap(async(req,res)=>{
    const p=coordinates.safeParse(req.body);
    if (!uuid.safeParse(req.params.id).success || !p.success) return res.status(400).json({error:'Invalid location'});
    const rider=await saveLocation(pool,userId(req),String(req.params.id),p.data.latitude,p.data.longitude);
    return rider?res.json({recorded:true,last_seen_at:rider.last_seen_at}):res.status(409).json({error:'Rider is offline or unavailable'});
  }));
  router.get('/:id/offers',wrap(async(req,res)=>{
    if (!uuid.safeParse(req.params.id).success) return res.status(400).json({error:'Invalid rider'});
    const rider=await pool.query('SELECT id FROM riders WHERE id=$1 AND user_id=$2',[req.params.id,userId(req)]);
    if (!rider.rowCount) return res.status(404).json({error:'Rider not found'});
    const offers=await pool.query(`SELECT id AS offer_id,order_id FROM delivery_offers
      WHERE rider_id=$1 AND status='PENDING' AND expires_at>now() ORDER BY expires_at`,[req.params.id]);
    res.json({offers:offers.rows});
  }));
  for (const action of ['accept','reject'] as const) {
    router.post(`/:id/offers/:offerId/${action}`,wrap(async(req,res)=>{
      if (!uuid.safeParse(req.params.id).success || !uuid.safeParse(req.params.offerId).success) return res.status(400).json({error:'Invalid offer'});
      try {
        const result=await respondToOffer(pool,String(req.params.id),userId(req),String(req.params.offerId),action==='accept');
        if (action==='reject') void enqueueDispatch(result.order_id).catch(error=>console.error('Dispatch enqueue:',error.message));
        return res.json(result);
      } catch(error) {
        const code=error instanceof Error?error.message:'';
        if (['OFFER_NOT_FOUND','RIDER_NOT_FOUND'].includes(code)) return res.status(404).json({error:'Offer not found'});
        if (['OFFER_EXPIRED','RIDER_OFFLINE','CAPACITY_FULL'].includes(code)) return res.status(409).json({error:code==='OFFER_EXPIRED'?'Offer expired or already handled':code==='RIDER_OFFLINE'?'Go online to accept offers':'Rider capacity is full'});
        throw error;
      }
    }));
  }
  return router;
}
