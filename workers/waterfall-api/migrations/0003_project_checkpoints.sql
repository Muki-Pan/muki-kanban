-- 0002 is reserved for #17. Independent of owner_actions and task leases.
CREATE TABLE project_checkpoints (
  project_id TEXT NOT NULL REFERENCES projects(id),
  version INTEGER NOT NULL CHECK (version > 0),
  request_id TEXT NOT NULL,
  credential_id TEXT NOT NULL REFERENCES agent_credentials(id),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  saved_at TEXT NOT NULL,
  PRIMARY KEY (project_id, version),
  UNIQUE (project_id, request_id)
);
