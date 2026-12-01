-- Distributed per-role AI concurrency leases so horizontal app replicas share ai.<role>.concurrency globally.
CREATE TABLE ai_role_leases (
  role        text NOT NULL,
  slot        integer NOT NULL,
  owner       text NOT NULL,
  lease_until timestamptz NOT NULL,
  PRIMARY KEY (role, slot)
);
