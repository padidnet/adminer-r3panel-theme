-- SQLite version of demo/schema.sql (INSERT statements are appended from demo/schema.sql).
PRAGMA foreign_keys = ON;

CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  website TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT 1,
  tier TEXT NOT NULL DEFAULT 'free' CHECK (tier IN ('free','pro','enterprise')),
  country TEXT NOT NULL,
  notes TEXT NULL,
  profile JSON NULL,
  avatar BLOB NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  price NUMERIC NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  is_featured BOOLEAN NOT NULL DEFAULT 0,
  description TEXT NULL,
  metadata JSON NULL
);
CREATE INDEX idx_products_category ON products (category);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','shipped','completed','cancelled')),
  total NUMERIC NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_orders_customer ON orders (customer_id);
CREATE INDEX idx_orders_status ON orders (status);
CREATE INDEX idx_orders_created_at ON orders (created_at);

CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products (id),
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC NOT NULL,
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE reviews (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  product_id INTEGER NOT NULL REFERENCES products (id),
  rating INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NULL,
  is_published BOOLEAN NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_reviews_customer ON reviews (customer_id);
CREATE INDEX idx_reviews_product ON reviews (product_id);

CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NULL REFERENCES customers (id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('login','order','refund','note','alert')),
  amount NUMERIC NULL,
  message TEXT NULL,
  payload JSON NULL,
  raw BLOB NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_events_customer ON events (customer_id);
CREATE INDEX idx_events_kind ON events (kind);
