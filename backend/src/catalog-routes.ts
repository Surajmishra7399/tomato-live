import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req,res).catch(next)};
const id=z.string().uuid();
const actor=(req:Request)=>(req as any).user.id as string;
export function catalogRouter(pool:Pool){
  const r=Router();
  r.get('/offers',wrap(async(_req,res)=>{
    const q=await pool.query(`SELECT code,discount_bps,minimum_cents,expires_at FROM checkout_coupons
      WHERE active AND (expires_at IS NULL OR expires_at>now()) ORDER BY code LIMIT 50`);
    return res.json(q.rows);
  }));
  r.get('/restaurants',wrap(async(_req,res)=>{
    const q=await pool.query(`SELECT r.id,r.name,r.street_address,r.image_url,r.opens_at,r.closes_at,
      r.service_radius_km,r.delivery_fee_cents, count(DISTINCT m.id)::int AS menu_count,
      round(avg(v.rating),1) AS rating,count(DISTINCT v.order_id)::int AS review_count
      FROM restaurants r JOIN menu_items m ON m.restaurant_id=r.id AND m.available
      LEFT JOIN restaurant_reviews v ON v.restaurant_id=r.id
      WHERE r.owner_id IN (SELECT user_id FROM partner_approvals WHERE status='APPROVED') AND r.is_open GROUP BY r.id ORDER BY r.name`);
    return res.json(q.rows);
  }));
  r.get('/restaurants/:id',wrap(async(req,res)=>{
    if(!id.safeParse(req.params.id).success)return res.status(400).json({error:'Invalid restaurant'});
    const q=await pool.query(`SELECT r.id,r.name,r.street_address,r.image_url,r.opens_at,r.closes_at,r.service_radius_km,
      r.delivery_fee_cents,round(avg(v.rating),1) AS rating,count(v.order_id)::int AS review_count
      FROM restaurants r LEFT JOIN restaurant_reviews v ON v.restaurant_id=r.id
      WHERE r.id=$1 AND r.owner_id IN (SELECT user_id FROM partner_approvals WHERE status='APPROVED') AND r.is_open GROUP BY r.id`,[req.params.id]);
    if(!q.rowCount)return res.status(404).json({error:'Restaurant unavailable'});
    const [menu,reviews]=await Promise.all([
      pool.query(`SELECT m.id,m.restaurant_id,r.name AS restaurant,m.name,m.image_url,m.price_cents/100.0 AS price,
        m.category,m.vegetarian,m.spicy,true AS orderable FROM menu_items m JOIN restaurants r ON r.id=m.restaurant_id
        WHERE r.id=$1 AND m.available ORDER BY m.category,m.name`,[req.params.id]),
      pool.query('SELECT rating,comment,created_at FROM restaurant_reviews WHERE restaurant_id=$1 ORDER BY created_at DESC LIMIT 30',[req.params.id])
    ]);
    return res.json({restaurant:q.rows[0],menu:menu.rows,reviews:reviews.rows});
  }));
  return r;
}
export function engagementRouter(pool:Pool){
  const r=Router();
  r.get('/favorites',wrap(async(req,res)=>{
    const q=await pool.query(`SELECT r.id,r.name,r.image_url,r.is_open FROM favorite_restaurants f
      JOIN restaurants r ON r.id=f.restaurant_id WHERE f.user_id=$1 ORDER BY f.created_at DESC`,[actor(req)]);
    return res.json(q.rows);
  }));
  r.put('/favorites/:id',wrap(async(req,res)=>{
    if(!id.safeParse(req.params.id).success)return res.status(400).json({error:'Invalid restaurant'});
    const q=await pool.query(`INSERT INTO favorite_restaurants(user_id,restaurant_id)
      SELECT $1,id FROM restaurants WHERE id=$2 AND owner_id IS NOT NULL
      ON CONFLICT DO NOTHING RETURNING restaurant_id`,[actor(req),req.params.id]);
    if(!q.rowCount){const exists=await pool.query('SELECT 1 FROM favorite_restaurants WHERE user_id=$1 AND restaurant_id=$2',[actor(req),req.params.id]);
      if(!exists.rowCount)return res.status(404).json({error:'Restaurant not found'});}
    return res.json({saved:true});
  }));
  r.delete('/favorites/:id',wrap(async(req,res)=>{
    if(!id.safeParse(req.params.id).success)return res.status(400).json({error:'Invalid restaurant'});
    await pool.query('DELETE FROM favorite_restaurants WHERE user_id=$1 AND restaurant_id=$2',[actor(req),req.params.id]);
    return res.json({saved:false});
  }));
  r.post('/reviews',wrap(async(req,res)=>{
    const p=z.object({orderId:id,rating:z.number().int().min(1).max(5),comment:z.string().trim().max(1000)}).safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Invalid review'});
    const q=await pool.query(`INSERT INTO restaurant_reviews(order_id,restaurant_id,customer_id,rating,comment)
      SELECT id,restaurant_id,customer_id,$3,$4 FROM orders WHERE id=$1 AND customer_id=$2 AND status='DELIVERED'
      ON CONFLICT(order_id) DO UPDATE SET rating=EXCLUDED.rating,comment=EXCLUDED.comment RETURNING order_id`,
      [p.data.orderId,actor(req),p.data.rating,p.data.comment]);
    return q.rowCount?res.json({saved:true}):res.status(404).json({error:'Delivered order not found'});
  }));
  r.get('/orders/:id/reorder',wrap(async(req,res)=>{
    if(!id.safeParse(req.params.id).success)return res.status(400).json({error:'Invalid order'});
    const q=await pool.query(`SELECT m.id,m.restaurant_id,r.name AS restaurant,m.name,m.image_url,m.price_cents/100.0 AS price,
      m.category,m.vegetarian,m.spicy,i.quantity FROM orders o JOIN order_items i ON i.order_id=o.id
      JOIN menu_items m ON m.id=i.menu_item_id JOIN restaurants r ON r.id=m.restaurant_id
      WHERE o.id=$1 AND o.customer_id=$2 AND m.available AND r.is_open AND r.owner_id IS NOT NULL`,[req.params.id,actor(req)]);
    return res.json(q.rows);
  }));
  r.get('/support',wrap(async(req,res)=>{
    const q=await pool.query('SELECT id,order_id,message,status,reply,created_at FROM support_tickets WHERE customer_id=$1 ORDER BY created_at DESC LIMIT 50',[actor(req)]);
    return res.json(q.rows);
  }));
  r.post('/support',wrap(async(req,res)=>{
    const p=z.object({orderId:id.optional(),message:z.string().trim().min(10).max(2000)}).safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Enter at least 10 characters'});
    if(p.data.orderId){const owned=await pool.query('SELECT 1 FROM orders WHERE id=$1 AND customer_id=$2',[p.data.orderId,actor(req)]);
      if(!owned.rowCount)return res.status(404).json({error:'Order not found'});}
    const q=await pool.query('INSERT INTO support_tickets(customer_id,order_id,message) VALUES($1,$2,$3) RETURNING id',
      [actor(req),p.data.orderId||null,p.data.message]);
    return res.status(201).json(q.rows[0]);
  }));
  return r;
}
