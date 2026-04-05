-- Initialization script for inventory database

CREATE TABLE IF NOT EXISTS inventory (
  id          UUID PRIMARY KEY,
  inventory_name VARCHAR(255) NOT NULL,
  description TEXT DEFAULT '',
  photo       VARCHAR(255) DEFAULT NULL,
  created_at  TIMESTAMP DEFAULT NOW()
);
