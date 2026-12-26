CREATE TABLE IF NOT EXISTS test_checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES users(id),
  items jsonb NOT NULL, delivery_address text NOT NULL, total_cents integer NOT NULL CHECK(total_cents>0),
  idempotency_key text NOT NULL, UNIQUE(customer_id,idempotency_key),
  created_at timestamptz NOT NULL DEFAULT now()
);
