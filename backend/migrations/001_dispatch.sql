-- Apply to existing databases before starting the dispatch worker.
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_offer_per_order
  ON delivery_offers(order_id) WHERE status='PENDING';
CREATE INDEX IF NOT EXISTS rider_locations_retention_idx ON rider_locations(recorded_at);
CREATE INDEX IF NOT EXISTS riders_online_seen_idx ON riders(last_seen_at) WHERE is_online;
