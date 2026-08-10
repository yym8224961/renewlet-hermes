-- 流水只表示实际发生的钱；subscription_id 是可选关联，订阅续费不会触发这里的写入。
CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'refund')),
  amount TEXT NOT NULL,
  currency TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  category TEXT NOT NULL,
  merchant TEXT,
  payment_method TEXT,
  subscription_id TEXT REFERENCES subscriptions(id) ON DELETE SET NULL,
  note TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL CHECK (source IN ('web', 'hermes', 'import', 'bank', 'alipay', 'wechat')),
  source_ref TEXT,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_transactions_user_occurred ON transactions(user_id, occurred_at DESC, id DESC);
CREATE INDEX idx_transactions_user_category_occurred ON transactions(user_id, category, occurred_at DESC);
CREATE INDEX idx_transactions_user_subscription ON transactions(user_id, subscription_id, occurred_at DESC);
CREATE UNIQUE INDEX idx_transactions_user_idempotency
  ON transactions(user_id, source, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND idempotency_key != '';
