-- Preserve token hashes while upgrading every dedicated Hermes credential to the fixed ledger scope set.
CREATE TABLE api_tokens_hermes_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) >= 1 AND length(name) <= 80),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 43),
  token_prefix TEXT NOT NULL CHECK (
    length(token_prefix) BETWEEN 6 AND 16
    AND (substr(token_prefix, 1, 4) = 'rlt_' OR substr(token_prefix, 1, 4) = 'rlh_')
  ),
  scopes_json TEXT NOT NULL CHECK (
    (substr(token_prefix, 1, 4) = 'rlt_' AND scopes_json = '["read"]')
    OR (
      substr(token_prefix, 1, 4) = 'rlh_'
      AND scopes_json = '["transactions:read","transactions:write","subscriptions:read","subscriptions:write"]'
    )
  ),
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO api_tokens_hermes_subscriptions (
  id, user_id, name, token_hash, token_prefix, scopes_json, last_used_at, created_at, updated_at
)
SELECT
  id,
  user_id,
  name,
  token_hash,
  token_prefix,
  CASE
    WHEN substr(token_prefix, 1, 4) = 'rlh_'
      THEN '["transactions:read","transactions:write","subscriptions:read","subscriptions:write"]'
    ELSE '["read"]'
  END,
  last_used_at,
  created_at,
  updated_at
FROM api_tokens;

DROP TABLE api_tokens;
ALTER TABLE api_tokens_hermes_subscriptions RENAME TO api_tokens;

CREATE INDEX idx_api_tokens_user_created ON api_tokens (user_id, created_at DESC, id DESC);
