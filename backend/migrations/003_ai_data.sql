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
