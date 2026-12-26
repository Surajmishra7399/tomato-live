import { Pool } from 'pg';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
try {
  const { rows } = await pool.query(`WITH events AS (
    SELECT order_id,
      min(occurred_at) FILTER (WHERE status='ACCEPTED') accepted,
      min(occurred_at) FILTER (WHERE status='READY') ready,
      min(occurred_at) FILTER (WHERE status='DELIVERED') delivered
    FROM order_events GROUP BY order_id
  ) SELECT count(*)::int AS orders,
    count(*) FILTER (WHERE e.delivered IS NOT NULL)::int AS delivered,
    count(*) FILTER (WHERE e.ready > e.accepted)::int AS prep_observations,
    count(*) FILTER (WHERE e.delivered > o.created_at AND r.latitude IS NOT NULL
      AND r.longitude IS NOT NULL AND o.customer_latitude IS NOT NULL
      AND o.customer_longitude IS NOT NULL)::int AS eta_observations
    FROM orders o JOIN restaurants r ON r.id=o.restaurant_id LEFT JOIN events e ON e.order_id=o.id`);
  console.log(JSON.stringify({ ...rows[0],
    aiConfigured: Boolean(process.env.AI_PROVIDER && process.env.AI_MODEL && process.env.AI_API_KEY),
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
  }, null, 2));
} finally { await pool.end(); }
