CREATE TABLE IF NOT EXISTS customer_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL, address text NOT NULL, latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180), created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS street_address text;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS opens_at time;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS closes_at time;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS service_radius_km numeric NOT NULL DEFAULT 5 CHECK(service_radius_km>0);
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS delivery_fee_cents integer NOT NULL DEFAULT 0 CHECK(delivery_fee_cents>=0);
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS tax_bps integer NOT NULL DEFAULT 0 CHECK(tax_bps BETWEEN 0 AND 10000);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_address text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS subtotal_cents integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee_cents integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_cents integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_cents integer NOT NULL DEFAULT 0;
UPDATE orders SET subtotal_cents=total_cents WHERE subtotal_cents=0 AND total_cents>0;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS instructions text;
CREATE TABLE IF NOT EXISTS checkout_coupons (
  code text PRIMARY KEY, discount_bps integer NOT NULL CHECK(discount_bps BETWEEN 1 AND 10000),
  minimum_cents integer NOT NULL DEFAULT 0 CHECK(minimum_cents>=0), active boolean NOT NULL DEFAULT false,
  expires_at timestamptz
);
CREATE TABLE IF NOT EXISTS refund_requests (
  order_id uuid PRIMARY KEY REFERENCES orders(id), amount_cents integer NOT NULL CHECK(amount_cents>0),
  status text NOT NULL DEFAULT 'PENDING_REVIEW' CHECK(status IN ('PENDING_REVIEW','PROCESSING','REFUNDED','REJECTED')),
  provider_payment_id text, provider_refund_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
