CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TYPE app_role AS ENUM ('CUSTOMER','RESTAURANT','RIDER','ADMIN');
CREATE TYPE order_status AS ENUM ('PLACED','ACCEPTED','PREPARING','READY','ASSIGNED','PICKED_UP','DELIVERED','CANCELLED');
CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),email text UNIQUE NOT NULL,password_hash text NOT NULL,role app_role NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE restaurants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid REFERENCES users(id),name text NOT NULL,latitude double precision CHECK(latitude BETWEEN -90 AND 90),longitude double precision CHECK(longitude BETWEEN -180 AND 180),is_open boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE menu_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),restaurant_id uuid NOT NULL REFERENCES restaurants(id),name text NOT NULL,price_cents integer NOT NULL CHECK(price_cents>0),category text,vegetarian boolean NOT NULL DEFAULT false,spicy boolean NOT NULL DEFAULT false,available boolean NOT NULL DEFAULT true);
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS image_url text;
CREATE TABLE riders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid UNIQUE NOT NULL REFERENCES users(id),is_online boolean NOT NULL DEFAULT false,capacity integer NOT NULL DEFAULT 1 CHECK(capacity BETWEEN 1 AND 5),latitude double precision CHECK(latitude BETWEEN -90 AND 90),longitude double precision CHECK(longitude BETWEEN -180 AND 180),last_seen_at timestamptz);
CREATE INDEX riders_location_idx ON riders(latitude,longitude);
CREATE TABLE orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid NOT NULL REFERENCES users(id),restaurant_id uuid NOT NULL REFERENCES restaurants(id),status order_status NOT NULL DEFAULT 'PLACED',idempotency_key text NOT NULL,customer_latitude double precision NOT NULL CHECK(customer_latitude BETWEEN -90 AND 90),customer_longitude double precision NOT NULL CHECK(customer_longitude BETWEEN -180 AND 180),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(customer_id,idempotency_key));
CREATE INDEX orders_status_created_idx ON orders(status,created_at DESC);
CREATE TABLE order_items(order_id uuid REFERENCES orders(id) ON DELETE CASCADE,menu_item_id uuid REFERENCES menu_items(id),quantity integer NOT NULL CHECK(quantity>0),unit_price_cents integer NOT NULL CHECK(unit_price_cents>0),PRIMARY KEY(order_id,menu_item_id));
CREATE TABLE assignments(order_id uuid PRIMARY KEY REFERENCES orders(id),rider_id uuid NOT NULL REFERENCES riders(id),state text NOT NULL CHECK(state IN ('OFFERED','ACCEPTED','RELEASED','COMPLETED')),offered_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,accepted_at timestamptz);
CREATE INDEX assignments_rider_active_idx ON assignments(rider_id) WHERE state IN ('OFFERED','ACCEPTED');
CREATE TABLE payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid UNIQUE NOT NULL REFERENCES orders(id),provider_ref text UNIQUE NOT NULL,status text NOT NULL CHECK(status IN ('PENDING','SUCCEEDED','FAILED')),created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE payment_events(provider_event_id text PRIMARY KEY,received_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE rider_locations(rider_id uuid NOT NULL REFERENCES riders(id),latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90),longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180),recorded_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(rider_id,recorded_at));
CREATE INDEX rider_locations_recent_idx ON rider_locations(rider_id,recorded_at DESC);
CREATE TABLE eta_predictions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES orders(id),predicted_minutes numeric NOT NULL,method text NOT NULL,features jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE orders ADD COLUMN IF NOT EXISTS total_cents integer NOT NULL DEFAULT 0 CHECK(total_cents>=0);
CREATE TABLE IF NOT EXISTS customer_profiles(user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,display_name text,preferences jsonb NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS delivery_offers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,rider_id uuid NOT NULL REFERENCES riders(id),status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','REJECTED','EXPIRED')),expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(order_id,rider_id));
CREATE INDEX IF NOT EXISTS offers_rider_pending_idx ON delivery_offers(rider_id,expires_at) WHERE status='PENDING';
CREATE TABLE IF NOT EXISTS predictions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text NOT NULL,subject_id uuid,predicted_value numeric NOT NULL,model_version text NOT NULL,features jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS support_interactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id),question text NOT NULL,answer text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS idempotency_keys(user_id uuid NOT NULL REFERENCES users(id),key text NOT NULL,response jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(user_id,key));
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_offer_per_order ON delivery_offers(order_id) WHERE status='PENDING';
CREATE INDEX IF NOT EXISTS rider_locations_retention_idx ON rider_locations(recorded_at);
CREATE INDEX IF NOT EXISTS riders_online_seen_idx ON riders(last_seen_at) WHERE is_online;

CREATE TABLE IF NOT EXISTS order_events (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status order_status NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_events_order_idx ON order_events(order_id,occurred_at);
CREATE OR REPLACE FUNCTION record_order_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO order_events(order_id,status,occurred_at) VALUES(NEW.id,NEW.status,NEW.created_at);
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO order_events(order_id,status,occurred_at) VALUES(NEW.id,NEW.status,NEW.updated_at);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS orders_record_event ON orders;
CREATE TRIGGER orders_record_event AFTER INSERT OR UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION record_order_event();
INSERT INTO order_events(order_id,status,occurred_at)
SELECT id,'PLACED',created_at FROM orders o
WHERE NOT EXISTS (SELECT 1 FROM order_events e WHERE e.order_id=o.id);
INSERT INTO order_events(order_id,status,occurred_at)
SELECT id,status,updated_at FROM orders o WHERE status<>'PLACED'
AND NOT EXISTS (SELECT 1 FROM order_events e WHERE e.order_id=o.id AND e.status=o.status);
CREATE TABLE IF NOT EXISTS rider_earnings (
  order_id uuid PRIMARY KEY REFERENCES assignments(order_id),
  amount_cents integer NOT NULL CHECK(amount_cents>0),
  recorded_at timestamptz NOT NULL DEFAULT now()
);


CREATE TABLE IF NOT EXISTS food_interactions (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES menu_items(id),
  kind text NOT NULL CHECK(kind IN ('VIEW','ADD','LIKE')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS food_interactions_user_idx ON food_interactions(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS ai_runs (
  id bigserial PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  module text NOT NULL,
  provider text NOT NULL,
  outcome text NOT NULL,
  duration_ms integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);


CREATE TABLE IF NOT EXISTS prediction_snapshots (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('eta','prep','delay')),
  predicted_value double precision NOT NULL,
  model_version text NOT NULL,
  features jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(order_id,kind)
);
CREATE INDEX IF NOT EXISTS prediction_snapshots_kind_idx ON prediction_snapshots(kind,created_at);


CREATE TABLE IF NOT EXISTS payment_links (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  provider_link_id text UNIQUE NOT NULL,
  payment_url text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PAID','CANCELLED','EXPIRED')),
  updated_at timestamptz NOT NULL DEFAULT now()
);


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
ALTER TABLE orders ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;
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

CREATE TABLE IF NOT EXISTS test_checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES users(id),
  items jsonb NOT NULL, delivery_address text NOT NULL, total_cents integer NOT NULL CHECK(total_cents>0),
  idempotency_key text NOT NULL, UNIQUE(customer_id,idempotency_key),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS favorite_restaurants (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 restaurant_id uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,restaurant_id)
);
CREATE TABLE IF NOT EXISTS restaurant_reviews (
 order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
 restaurant_id uuid NOT NULL REFERENCES restaurants(id), customer_id uuid NOT NULL REFERENCES users(id),
 rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5), comment text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS restaurant_reviews_restaurant_idx ON restaurant_reviews(restaurant_id);
CREATE TABLE IF NOT EXISTS support_tickets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES users(id),
 order_id uuid REFERENCES orders(id), message text NOT NULL,
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','RESOLVED')),
 reply text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS image_url text;
CREATE TABLE IF NOT EXISTS partner_approvals (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 status text NOT NULL CHECK(status IN ('APPROVED','REJECTED','PENDING')),
 reviewed_by uuid REFERENCES users(id), reviewed_at timestamptz,
 reason text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS audit_events (
 id bigserial PRIMARY KEY, actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL, subject_id uuid, details jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_events_created_idx ON audit_events(created_at DESC);
CREATE TABLE IF NOT EXISTS auth_tokens (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 purpose text NOT NULL CHECK(purpose IN ('VERIFY','RESET')), expires_at timestamptz NOT NULL
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS auth_tokens_expiry_idx ON auth_tokens(expires_at);
