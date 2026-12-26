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
