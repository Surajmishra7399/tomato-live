import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req,res).catch(next)};
const owner=(req:Request)=>(req as any).user.id as string;

export function restaurantRouter(pool:Pool) {
  const router=Router();
  router.get('/me',wrap(async(req,res)=>{
    const restaurant=await pool.query('SELECT id,name,latitude,longitude,is_open,street_address,opens_at,closes_at,service_radius_km,delivery_fee_cents,tax_bps FROM restaurants WHERE owner_id=$1 ORDER BY created_at LIMIT 1',[owner(req)]);
    if (!restaurant.rowCount) return res.json({restaurant:null,menu:[]});
    const menu=await pool.query('SELECT id,name,price_cents,available,category,vegetarian,spicy FROM menu_items WHERE restaurant_id=$1 ORDER BY name',[restaurant.rows[0].id]);
    res.json({restaurant:restaurant.rows[0],menu:menu.rows});
  }));
  router.patch('/me/settings',wrap(async(req,res)=>{
    const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
    const p=z.object({address:z.string().trim().min(5).max(500),opensAt:time,closesAt:time,
      radiusKm:z.number().positive().max(100),deliveryFee:z.number().min(0).max(10000),taxPercent:z.number().min(0).max(100)}).safeParse(req.body);
    if(!p.success)return res.status(400).json({error:'Invalid kitchen settings'});
    const v=p.data,r=await pool.query(`UPDATE restaurants SET street_address=$2,opens_at=$3,closes_at=$4,
      service_radius_km=$5,delivery_fee_cents=$6,tax_bps=$7 WHERE owner_id=$1 RETURNING id`,
      [owner(req),v.address,v.opensAt,v.closesAt,v.radiusKm,Math.round(v.deliveryFee*100),Math.round(v.taxPercent*100)]);
    return r.rowCount?res.json({updated:true}):res.status(404).json({error:'Kitchen not found'});
  }));
  router.post('/me',wrap(async(req,res)=>{
    const p=z.object({name:z.string().trim().min(2).max(120),latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).safeParse(req.body);
    if (!p.success) return res.status(400).json({error:'Name and valid kitchen coordinates are required'});
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[owner(req)]);
      const existing=await client.query('SELECT 1 FROM restaurants WHERE owner_id=$1',[owner(req)]);
      if (existing.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({error:'Restaurant already exists'}); }
      const result=await client.query(`INSERT INTO restaurants(owner_id,name,latitude,longitude)
        VALUES($1,$2,$3,$4) RETURNING id,name,latitude,longitude,is_open`,[owner(req),p.data.name,p.data.latitude,p.data.longitude]);
      await client.query('COMMIT');
      res.status(201).json(result.rows[0]);
    } catch(error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }));
  router.post('/me/availability',wrap(async(req,res)=>{
    const p=z.object({open:z.boolean()}).safeParse(req.body);
    if (!p.success) return res.status(400).json({error:'Invalid availability'});
    const result=await pool.query('UPDATE restaurants SET is_open=$2 WHERE owner_id=$1 RETURNING id,is_open',[owner(req),p.data.open]);
    return result.rowCount?res.json(result.rows[0]):res.status(404).json({error:'Restaurant not found'});
  }));
  router.post('/me/menu',wrap(async(req,res)=>{
    const p=z.object({name:z.string().trim().min(2).max(120),price:z.number().positive().max(100000),category:z.string().trim().min(1).max(60),vegetarian:z.boolean(),spicy:z.boolean(),image_url:z.string().max(1000).optional()}).safeParse(req.body);
    if (!p.success) return res.status(400).json({error:'Invalid menu item'});
    const result=await pool.query(`INSERT INTO menu_items(restaurant_id,name,price_cents,category,vegetarian,spicy,image_url)
      SELECT id,$2,$3,$4,$5,$6,$7 FROM restaurants WHERE owner_id=$1
      RETURNING id,name,price_cents,available`,[owner(req),p.data.name,Math.round(p.data.price*100),p.data.category,p.data.vegetarian,p.data.spicy,p.data.image_url||null]);
    return result.rowCount?res.status(201).json(result.rows[0]):res.status(404).json({error:'Restaurant not found'});
  }));
  router.patch('/me/menu/:id',wrap(async(req,res)=>{
    const p=z.object({name:z.string().trim().min(2).max(120).optional(),price:z.number().positive().max(100000).optional(),
      category:z.string().trim().min(1).max(60).optional(),vegetarian:z.boolean().optional(),spicy:z.boolean().optional(),available:z.boolean().optional()}).safeParse(req.body);
    if (!p.success || !uuid(req.params.id)) return res.status(400).json({error:'Invalid menu update'});
    const v=p.data;
    const result=await pool.query(`UPDATE menu_items m SET name=coalesce($3,m.name),price_cents=coalesce($4,m.price_cents),
      category=coalesce($5,m.category),vegetarian=coalesce($6,m.vegetarian),spicy=coalesce($7,m.spicy),available=coalesce($8,m.available)
      FROM restaurants r WHERE m.restaurant_id=r.id AND r.owner_id=$1 AND m.id=$2 RETURNING m.id`,
      [owner(req),req.params.id,v.name??null,v.price==null?null:Math.round(v.price*100),v.category??null,v.vegetarian??null,v.spicy??null,v.available??null]);
    return result.rowCount?res.json(result.rows[0]):res.status(404).json({error:'Menu item not found'});
  }));
  router.get('/me/insights',wrap(async(req,res)=>{
    const [summary,items]=await Promise.all([
      pool.query(`SELECT count(*)::int AS orders,count(*) FILTER(WHERE o.status='DELIVERED')::int AS delivered,
        coalesce(sum(o.total_cents) FILTER(WHERE o.status='DELIVERED'),0) AS revenue_cents,
        count(*) FILTER(WHERE o.status IN ('PLACED','ACCEPTED','PREPARING'))::int AS pending
        FROM orders o JOIN restaurants r ON r.id=o.restaurant_id WHERE r.owner_id=$1`,[owner(req)]),
      pool.query(`SELECT m.id,m.name,coalesce(sum(i.quantity) FILTER(WHERE o.status='DELIVERED'),0)::int AS sold,
        coalesce(sum(i.quantity*i.unit_price_cents) FILTER(WHERE o.status='DELIVERED'),0) AS revenue_cents
        FROM menu_items m JOIN restaurants r ON r.id=m.restaurant_id LEFT JOIN order_items i ON i.menu_item_id=m.id
        LEFT JOIN orders o ON o.id=i.order_id WHERE r.owner_id=$1 GROUP BY m.id ORDER BY sold DESC,m.name`,[owner(req)])
    ]);
    res.json({summary:summary.rows[0],items:items.rows});
  }));
  return router;
}

function uuid(value:unknown) { return z.string().uuid().safeParse(value).success; }
