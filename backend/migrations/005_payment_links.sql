CREATE TABLE IF NOT EXISTS payment_links (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  provider_link_id text UNIQUE NOT NULL,
  payment_url text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PAID','CANCELLED','EXPIRED')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
