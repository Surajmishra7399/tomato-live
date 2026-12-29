import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { distanceKm } from './geo.js';

export const checkoutInput=z.object({
  restaurantId:z.string().uuid(),
  items:z.array(z.object({menuItemId:z.string().uuid(),quantity:z.number().int().min(1).max(20),
    instructions:z.string().trim().max(250).optional()})).min(1).max(50),
  latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),
  address:z.string().trim().min(5).max(500).optional(),coupon:z.string().trim().max(40).optional(),
  scheduledAt:z.string().datetime({offset:true}).optional()
});
export class CheckoutError extends Error {}
export const sampleKitchenId='8e50a3f0-2500-4000-8000-000000000001';
export async function quoteCheckout(db:Pool|PoolClient,input:z.infer<typeof checkoutInput>,testMode=false) {
  if(input.scheduledAt){
    const delay=Date.parse(input.scheduledAt)-Date.now();
    if(delay<30*60000||delay>7*86400000)throw new CheckoutError('Choose a time between 30 minutes and 7 days from now');
  }
  const ids=input.items.map(i=>i.menuItemId);
  if(new Set(ids).size!==ids.length)throw new CheckoutError('Duplicate cart items');
  const kitchen=await db.query(`SELECT *, CASE WHEN opens_at IS NULL OR closes_at IS NULL OR opens_at=closes_at THEN true
    WHEN opens_at<closes_at THEN (coalesce($2::timestamptz,now()) AT TIME ZONE 'Asia/Kolkata')::time BETWEEN opens_at AND closes_at
    ELSE (coalesce($2::timestamptz,now()) AT TIME ZONE 'Asia/Kolkata')::time>=opens_at OR (coalesce($2::timestamptz,now()) AT TIME ZONE 'Asia/Kolkata')::time<=closes_at END within_hours
    FROM restaurants WHERE id=$1`,[input.restaurantId,input.scheduledAt||null]);
  const r=kitchen.rows[0];
  const sample=testMode&&input.restaurantId===sampleKitchenId&&r&&!r.owner_id;
  if(testMode&&!sample)throw new CheckoutError('Test checkout is available only for the sample kitchen');
  if(!r||(!r.owner_id&&!sample)||!r.is_open||!r.within_hours)throw new CheckoutError('Restaurant is currently unavailable');
  if(!sample){
    const approval=await db.query("SELECT 1 FROM partner_approvals WHERE user_id=$1 AND status='APPROVED'",[r.owner_id]);
    if(!approval.rowCount)throw new CheckoutError('Restaurant is currently unavailable');
  }
  const distance=distanceKm(r.latitude,r.longitude,input.latitude,input.longitude);
  const radius=sample?Math.max(25,Number(r.service_radius_km)):Number(r.service_radius_km);
  if(distance==null||distance>radius)throw new CheckoutError('Delivery address is outside the restaurant service area');
  const menu=await db.query('SELECT id,name,price_cents FROM menu_items WHERE restaurant_id=$1 AND available AND id=ANY($2::uuid[])',[input.restaurantId,ids]);
  if(menu.rowCount!==ids.length)throw new CheckoutError('One or more dishes are unavailable');
  const subtotal=input.items.reduce((sum,i)=>sum+Number(menu.rows.find(m=>m.id===i.menuItemId).price_cents)*i.quantity,0);
  let discount=0;
  if(input.coupon){
    const coupon=await db.query('SELECT * FROM checkout_coupons WHERE code=$1 AND active AND (expires_at IS NULL OR expires_at>now())',[input.coupon.toUpperCase()]);
    const c=coupon.rows[0];
    if(!c||subtotal<c.minimum_cents)throw new CheckoutError('Coupon is invalid or minimum order is not met');
    discount=Math.round(subtotal*Number(c.discount_bps)/10000);
  }
  const fee=Number(r.delivery_fee_cents),tax=Math.round((subtotal-discount)*Number(r.tax_bps)/10000);
  return {menu:menu.rows,subtotal,fee,tax,discount,total:subtotal-discount+fee+tax,distanceKm:Math.round(distance*10)/10};
}
