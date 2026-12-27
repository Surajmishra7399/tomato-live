import {Pool} from 'pg';
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1});
try{
 const q=await pool.query(`SELECT (SELECT count(*)::int FROM orders) total,
 (SELECT count(*)::int FROM orders WHERE status='DELIVERED') delivered,
 (SELECT count(DISTINCT order_id)::int FROM order_events WHERE status='READY') ready,
 (SELECT count(*)::int FROM prediction_snapshots) snapshots,
 (SELECT count(*)::int FROM restaurants WHERE owner_id IS NOT NULL) owned_kitchens`);
 console.log(JSON.stringify(q.rows[0]));
 console.log('AI configuration available:',Boolean(process.env.AI_API_KEY&&process.env.AI_MODEL),
 'Neon gateway credentials present:',Boolean(process.env.NEON_AI_GATEWAY_TOKEN&&process.env.NEON_AI_GATEWAY_BASE_URL));
}finally{await pool.end();}
