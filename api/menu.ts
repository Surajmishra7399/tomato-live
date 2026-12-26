import { Pool } from 'pg';
import type { IncomingMessage, ServerResponse } from 'node:http';

const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3});
export default async function menu(req:IncomingMessage,res:ServerResponse) {
  res.setHeader('Content-Type','application/json; charset=utf-8');
  if(req.method!=='GET'){res.statusCode=405;res.end(JSON.stringify({error:'Method not allowed'}));return;}
  try {
    const url=new URL(req.url||'/','http://localhost'),requested=Number(url.searchParams.get('maxPrice'));
    const max=Number.isFinite(requested)&&requested>0?Math.min(requested,21474836.47):21474836.47;
    const result=await pool.query(`SELECT m.id,m.restaurant_id,m.name,m.image_url,m.price_cents/100.0 AS price,
      m.category,m.vegetarian,m.spicy,r.name AS restaurant,(r.owner_id IS NOT NULL) AS orderable
      FROM menu_items m JOIN restaurants r ON r.id=m.restaurant_id
      WHERE m.available=true AND r.is_open=true AND m.price_cents<=$1 ORDER BY r.name,m.name`,[Math.round(max*100)]);
    res.statusCode=200;res.end(JSON.stringify(result.rows));
  } catch {
    res.statusCode=503;res.end(JSON.stringify({error:'Menu service unavailable'}));
  }
}
