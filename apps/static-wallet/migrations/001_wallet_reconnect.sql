CREATE TABLE wallet_backup_migrations (
  version INTEGER PRIMARY KEY CHECK (version > 0)
);

CREATE TABLE wallet_backup_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  scope TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempt_json TEXT NOT NULL CHECK (json_valid(attempt_json))
);

CREATE INDEX wallet_backup_attempts_expiry ON wallet_backup_attempts (expires_at);

CREATE TABLE wallet_backup_credentials (
  rp_id TEXT NOT NULL,
  credential_id TEXT NOT NULL,
  user_handle TEXT NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL CHECK (counter BETWEEN 0 AND 4294967295),
  device_type TEXT NOT NULL CHECK (device_type IN ('singleDevice', 'multiDevice')),
  backed_up INTEGER NOT NULL CHECK (backed_up IN (0, 1)),
  revision INTEGER NOT NULL CHECK (revision > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (rp_id, credential_id)
);

CREATE TABLE wallet_backup_records (
  scope TEXT NOT NULL,
  rp_id TEXT NOT NULL,
  credential_id TEXT NOT NULL,
  safe TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  revision INTEGER NOT NULL CHECK (revision > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (scope, rp_id, credential_id, safe),
  FOREIGN KEY (rp_id, credential_id) REFERENCES wallet_backup_credentials (rp_id, credential_id)
);

INSERT INTO wallet_backup_migrations (version) VALUES (1);
