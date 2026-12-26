import { Pool } from 'pg';
import { mkdir, writeFile } from 'node:fs/promises';

const pool=new Pool({connectionString:process.env.DATABASE_URL});
try {
  const rows=await pool.query(`SELECT o.restaurant_id,o.created_at,r.latitude restaurant_lat,r.longitude restaurant_lng,
    o.customer_latitude customer_lat,o.customer_longitude customer_lng,
    (SELECT coalesce(sum(quantity),0) FROM order_items i WHERE i.order_id=o.id) item_count,
    (SELECT count(*) FROM orders x WHERE x.restaurant_id=o.restaurant_id AND x.created_at<=o.created_at
      AND x.created_at>o.created_at-interval '1 hour') restaurant_orders_hour,
    (SELECT min(occurred_at) FROM order_events e WHERE e.order_id=o.id AND status='ACCEPTED') accepted_at,
    (SELECT min(occurred_at) FROM order_events e WHERE e.order_id=o.id AND status='READY') ready_at,
    (SELECT min(occurred_at) FROM order_events e WHERE e.order_id=o.id AND status='DELIVERED') delivered_at
    FROM orders o JOIN restaurants r ON r.id=o.restaurant_id ORDER BY o.created_at`);
  await mkdir('ml/data',{recursive:true});
  await writeFile('ml/data/training.json',JSON.stringify(rows.rows));
  console.log('Exported '+rows.rowCount+' operational records');
} finally {await pool.end();}
