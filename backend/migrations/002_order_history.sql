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
