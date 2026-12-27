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
