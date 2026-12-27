import type { Pool, PoolClient } from 'pg';

export const OFFER_SECONDS = 30;
export const RIDER_STALE_SECONDS = 60;
export const dispatchRadiusMeters = Math.max(100, Math.min(100000, Number(process.env.DISPATCH_RADIUS_METERS) || 5000));

async function riderLoad(client: PoolClient, riderId: string) {
  const result = await client.query(`SELECT
    (SELECT count(*) FROM assignments WHERE rider_id=$1 AND state='ACCEPTED') +
    (SELECT count(*) FROM delivery_offers WHERE rider_id=$1 AND status='PENDING' AND expires_at>now()) AS load`, [riderId]);
  return Number(result.rows[0].load);
}

/** Called only by the queue worker. An order lock serializes offers for an order,
 * and a rider lock serializes capacity reservations across different orders. */
export async function dispatchOrder(pool: Pool, orderId: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const order = await client.query(`SELECT o.status,r.latitude,r.longitude FROM orders o
      JOIN restaurants r ON r.id=o.restaurant_id WHERE o.id=$1 FOR UPDATE OF o`, [orderId]);
    if (!order.rowCount || order.rows[0].status !== 'READY') { await client.query('COMMIT'); return; }
    await client.query(`UPDATE delivery_offers d SET status='EXPIRED' FROM riders r
      WHERE d.order_id=$1 AND d.rider_id=r.id AND d.status='PENDING'
      AND (d.expires_at<=now() OR NOT r.is_online OR r.last_seen_at IS NULL OR r.last_seen_at<now()-interval '60 seconds')`, [orderId]);
    const pending = await client.query("SELECT 1 FROM delivery_offers WHERE order_id=$1 AND status='PENDING'", [orderId]);
    const assigned = await client.query("SELECT 1 FROM assignments WHERE order_id=$1 AND state='ACCEPTED'", [orderId]);
    const { latitude, longitude } = order.rows[0];
    if (pending.rowCount || assigned.rowCount || latitude == null || longitude == null) { await client.query('COMMIT'); return; }

    const skipped: string[] = [];
    for (let attempt=0; attempt<20; attempt++) {
      const candidate = await client.query(`SELECT r.id,r.capacity,
        12742000 * asin(sqrt(least(1.0,greatest(0.0,
          power(sin(radians(r.latitude-$1)/2),2) + cos(radians($1))*cos(radians(r.latitude))*power(sin(radians(r.longitude-$2)/2),2)
        )))) AS distance
        FROM riders r WHERE r.user_id IN (SELECT user_id FROM partner_approvals WHERE status='APPROVED') AND r.is_online AND r.latitude IS NOT NULL AND r.longitude IS NOT NULL
          AND r.last_seen_at>now()-interval '60 seconds'
          AND r.latitude BETWEEN $1-($3/111000.0) AND $1+($3/111000.0)
          AND NOT (r.id=ANY($4::uuid[]))
          AND NOT EXISTS (SELECT 1 FROM delivery_offers d WHERE d.order_id=$5 AND d.rider_id=r.id)
          AND (SELECT count(*) FROM assignments a WHERE a.rider_id=r.id AND a.state='ACCEPTED')
            + (SELECT count(*) FROM delivery_offers d WHERE d.rider_id=r.id AND d.status='PENDING' AND d.expires_at>now()) < r.capacity
        ORDER BY distance,r.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED`, [latitude,longitude,dispatchRadiusMeters,skipped,orderId]);
      if (!candidate.rowCount || Number(candidate.rows[0].distance)>dispatchRadiusMeters) break;
      const rider = candidate.rows[0];
      // Recheck after the lock using a fresh statement snapshot.
      if (await riderLoad(client,rider.id) >= rider.capacity) { skipped.push(rider.id); continue; }
      await client.query(`INSERT INTO delivery_offers(order_id,rider_id,expires_at)
        VALUES($1,$2,now()+make_interval(secs=>$3))`, [orderId,rider.id,OFFER_SECONDS]);
      break;
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function respondToOffer(pool: Pool, riderId: string, userId: string, offerId: string, accept: boolean) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT order_id FROM delivery_offers WHERE id=$1 AND rider_id=$2', [offerId,riderId]);
    if (!found.rowCount) throw new Error('OFFER_NOT_FOUND');
    const orderId = found.rows[0].order_id;
    const order = await client.query('SELECT status FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
    const rider = await client.query(`SELECT capacity,is_online,last_seen_at>now()-interval '60 seconds' AS fresh
      FROM riders WHERE id=$1 AND user_id=$2 FOR UPDATE`, [riderId,userId]);
    if (!rider.rowCount) throw new Error('RIDER_NOT_FOUND');
    const offer = await client.query("SELECT status,expires_at>now() AS current,expires_at FROM delivery_offers WHERE id=$1 FOR UPDATE", [offerId]);
    if (!order.rowCount || order.rows[0].status!=='READY' || offer.rows[0]?.status!=='PENDING' || !offer.rows[0].current) throw new Error('OFFER_EXPIRED');
    if (accept) {
      if (!rider.rows[0].is_online || !rider.rows[0].fresh) throw new Error('RIDER_OFFLINE');
      // The pending offer already reserves one slot.
      if (await riderLoad(client,riderId)>rider.rows[0].capacity) throw new Error('CAPACITY_FULL');
      await client.query(`INSERT INTO assignments(order_id,rider_id,state,expires_at,accepted_at)
        VALUES($1,$2,'ACCEPTED',$3,now())`, [orderId,riderId,offer.rows[0].expires_at]);
      await client.query("UPDATE orders SET status='ASSIGNED',updated_at=now() WHERE id=$1", [orderId]);
    }
    await client.query('UPDATE delivery_offers SET status=$2 WHERE id=$1', [offerId,accept?'ACCEPTED':'REJECTED']);
    await client.query('COMMIT');
    return {order_id:orderId,status:accept?'ASSIGNED':'REJECTED'};
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
