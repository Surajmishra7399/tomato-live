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
