import type { Pool } from 'pg';
import { enqueueDispatch } from './dispatch-queue.js';
import { kickVercelDispatch } from './vercel-dispatch.js';

type Actor={id:string;role:string};
const transitions:Record<string,string[]>={
  PLACED:['ACCEPTED','CANCELLED'], ACCEPTED:['PREPARING','READY','CANCELLED'],
  PREPARING:['READY','CANCELLED'], READY:['CANCELLED'],
  ASSIGNED:['PICKED_UP','CANCELLED'], PICKED_UP:['DELIVERED'],
};

export async function transitionOrder(pool:Pool,id:string,status:string,actor:Actor) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const result=await client.query(`SELECT o.status,o.customer_id,r.owner_id,
      o.scheduled_at IS NOT NULL AND o.scheduled_at>now()+interval '30 minutes' AS too_early FROM orders o
      JOIN restaurants r ON r.id=o.restaurant_id WHERE o.id=$1 FOR UPDATE OF o`,[id]);
    if (!result.rowCount) throw new Error('NOT_FOUND');
    const order=result.rows[0];
    if(status==='ACCEPTED'&&order.too_early)throw new Error('SCHEDULE_NOT_DUE');
    if (!transitions[order.status]?.includes(status)) throw new Error('INVALID_TRANSITION');
    const delivery=['PICKED_UP','DELIVERED'].includes(status);
    if (actor.role==='CUSTOMER') {
      if (status!=='CANCELLED' || order.status!=='PLACED' || order.customer_id!==actor.id) throw new Error('FORBIDDEN');
    } else if (actor.role==='RESTAURANT') {
      if (delivery || order.owner_id!==actor.id) throw new Error('FORBIDDEN');
    } else if (actor.role==='RIDER') {
      if (!delivery) throw new Error('FORBIDDEN');
      const assignment=await client.query(`SELECT 1 FROM assignments a JOIN riders r ON r.id=a.rider_id
        WHERE a.order_id=$1 AND a.state='ACCEPTED' AND r.user_id=$2`,[id,actor.id]);
      if (!assignment.rowCount) throw new Error('FORBIDDEN');
    } else if (actor.role!=='ADMIN') throw new Error('FORBIDDEN');
    if (status==='ACCEPTED') {
      const paid=await client.query("SELECT 1 FROM payments WHERE order_id=$1 AND status='SUCCEEDED'",[id]);
      if (!paid.rowCount) throw new Error('PAYMENT_REQUIRED');
    }
    await client.query('UPDATE orders SET status=$2,updated_at=now() WHERE id=$1',[id,status]);
    if (status==='DELIVERED') await client.query("UPDATE assignments SET state='COMPLETED' WHERE order_id=$1 AND state='ACCEPTED'",[id]);
    if (status==='CANCELLED') {
      await client.query("UPDATE assignments SET state='RELEASED' WHERE order_id=$1 AND state='ACCEPTED'",[id]);
      await client.query("UPDATE delivery_offers SET status='EXPIRED' WHERE order_id=$1 AND status='PENDING'",[id]);
      await client.query(`INSERT INTO refund_requests(order_id,amount_cents)
        SELECT o.id,o.total_cents FROM orders o JOIN payments p ON p.order_id=o.id
        WHERE o.id=$1 AND p.status='SUCCEEDED' AND o.total_cents>0 ON CONFLICT(order_id) DO NOTHING`,[id]);
    }
    await client.query('COMMIT');
    // The recurring worker sweep also picks up READY orders if Redis is unavailable.
    if (status==='READY') {
      await enqueueDispatch(id).catch(error=>console.error('Dispatch enqueue:',error.message));
      kickVercelDispatch(pool);
    }
    return {id,status};
  } catch(error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
