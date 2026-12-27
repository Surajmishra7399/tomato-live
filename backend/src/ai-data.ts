import type { Pool } from 'pg';
import { z } from 'zod';
import { orderPrediction } from './prediction-service.js';

export const foodFilters=z.object({
  term:z.string().max(100).optional(),category:z.string().max(60).optional(),
  vegetarian:z.boolean().optional(),spicy:z.boolean().optional(),maxPrice:z.number().positive().max(100000).optional(),
  latitude:z.number().min(-90).max(90).optional(),longitude:z.number().min(-180).max(180).optional()
});
export type FoodFilters=z.infer<typeof foodFilters>;
export async function searchFood(pool:Pool,f:FoodFilters,userId?:string) {
  const result=await pool.query(`SELECT m.id,m.restaurant_id,m.name,m.image_url,m.price_cents/100.0 AS price,
    m.category,m.vegetarian,m.spicy,r.name AS restaurant,(r.owner_id IS NOT NULL) AS orderable,coalesce(s.sold,0) AS sold
    FROM menu_items m JOIN restaurants r ON r.id=m.restaurant_id
    LEFT JOIN LATERAL (SELECT sum(i.quantity) AS sold FROM order_items i JOIN orders o ON o.id=i.order_id
      WHERE i.menu_item_id=m.id AND o.status='DELIVERED') s ON true
    WHERE m.available AND r.is_open AND (r.owner_id IN (SELECT user_id FROM partner_approvals WHERE status='APPROVED')
      OR (r.id='8e50a3f0-2500-4000-8000-000000000001' AND r.owner_id IS NULL)) AND ($1::text IS NULL OR m.name ILIKE '%'||$1||'%' OR r.name ILIKE '%'||$1||'%' OR m.category ILIKE '%'||$1||'%')
      AND ($2::text IS NULL OR lower(m.category)=lower($2))
      AND ($3::boolean IS NULL OR m.vegetarian=$3) AND ($4::boolean IS NULL OR m.spicy=$4)
      AND ($5::numeric IS NULL OR m.price_cents<=$5*100)
      AND ($6::float8 IS NULL OR $7::float8 IS NULL OR (r.latitude IS NOT NULL AND r.longitude IS NOT NULL
        AND 12742*asin(sqrt(least(1.0,greatest(0.0,power(sin(radians(r.latitude-$6)/2),2)
          +cos(radians($6))*cos(radians(r.latitude))*power(sin(radians(r.longitude-$7)/2),2)))))<=10))
    ORDER BY (SELECT count(*) FROM food_interactions f WHERE f.user_id=$8::uuid AND f.menu_item_id=m.id AND f.kind IN ('ADD','LIKE')) DESC,
      (SELECT coalesce(sum(i.quantity),0) FROM order_items i JOIN orders o ON o.id=i.order_id
        WHERE o.customer_id=$8::uuid AND o.status='DELIVERED' AND i.menu_item_id=m.id) DESC,
      coalesce(s.sold,0) DESC,m.name LIMIT 30`,
    [f.term||null,f.category||null,f.vegetarian??null,f.spicy??null,f.maxPrice??null,f.latitude??null,f.longitude??null,userId||null]);
  return result.rows;
}
export function interpretFoodQuery(text:string):FoodFilters {
  const q=text.toLowerCase(),budget=q.match(/(?:under|below|less than|up to|₹|rs\.?)\s*₹?\s*(\d+)/);
  const dish=['biryani','dosa','paneer','chicken','dal','rice','pizza','samosa','thali','noodles'].find(w=>new RegExp('\\b'+w+'\\b').test(q));
  const category=['breakfast','lunch','dinner','dessert'].find(w=>q.includes(w));
  return {...(dish?{term:dish}:{}),...(category?{category}:{}),...(budget?{maxPrice:Number(budget[1])}:{}),
    ...(/vegetarian|\bveg\b/.test(q)?{vegetarian:true}:{}),...(/non.?veg/.test(q)?{vegetarian:false}:{}),
    ...(/spicy|hot/.test(q)?{spicy:true}:{})};
}
export async function orderEvidence(pool:Pool,id:string,actor:{id:string;role:string}) {
  const r=await pool.query(`SELECT o.id,o.status,o.created_at,o.updated_at,o.customer_latitude,o.customer_longitude,
    r.name AS restaurant,r.latitude AS restaurant_latitude,r.longitude AS restaurant_longitude,
    rd.latitude AS rider_latitude,rd.longitude AS rider_longitude,rd.last_seen_at,
    p.status AS payment_status,
    (SELECT json_agg(json_build_object('status',e.status,'at',e.occurred_at) ORDER BY e.occurred_at) FROM order_events e WHERE e.order_id=o.id) AS events
    FROM orders o JOIN restaurants r ON r.id=o.restaurant_id LEFT JOIN assignments a ON a.order_id=o.id AND a.state='ACCEPTED'
    LEFT JOIN riders rd ON rd.id=a.rider_id LEFT JOIN payments p ON p.order_id=o.id
    WHERE o.id=$1 AND (o.customer_id=$2 OR r.owner_id=$2 OR rd.user_id=$2 OR $3='ADMIN')`,[id,actor.id,actor.role]);
  if (!r.rowCount) return null;
  const o=r.rows[0],prediction=await orderPrediction(pool,id);
  const fresh=o.last_seen_at&&Date.now()-new Date(o.last_seen_at).getTime()<60000;
  return {...o,rider_latitude:fresh?o.rider_latitude:null,rider_longitude:fresh?o.rider_longitude:null,
    eta:prediction?.eta,preparation:prediction?.prep,delay:prediction?.delay,location_fresh:Boolean(fresh)};
}
