-- Demo schema/data for the generic Adminer theme (MySQL/MariaDB).
DROP DATABASE IF EXISTS adminer_demo;
CREATE DATABASE adminer_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'adminer_demo'@'127.0.0.1' IDENTIFIED BY 'adminer_demo';
CREATE USER IF NOT EXISTS 'adminer_demo'@'localhost' IDENTIFIED BY 'adminer_demo';
GRANT ALL PRIVILEGES ON adminer_demo.* TO 'adminer_demo'@'127.0.0.1';
GRANT ALL PRIVILEGES ON adminer_demo.* TO 'adminer_demo'@'localhost';
FLUSH PRIVILEGES;
USE adminer_demo;

CREATE TABLE customers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  website VARCHAR(2048) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  tier ENUM('free','pro','enterprise') NOT NULL DEFAULT 'free',
  country CHAR(2) NOT NULL,
  notes TEXT NULL,
  profile JSON NULL,
  avatar BLOB NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE products (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(64) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  stock INT UNSIGNED NOT NULL DEFAULT 0,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  description TEXT NULL,
  metadata JSON NULL,
  PRIMARY KEY (id),
  KEY idx_products_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE orders (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id INT UNSIGNED NOT NULL,
  status ENUM('pending','processing','shipped','completed','cancelled') NOT NULL DEFAULT 'pending',
  total DECIMAL(10,2) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_orders_customer (customer_id),
  KEY idx_orders_status (status),
  KEY idx_orders_created_at (created_at),
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE order_items (
  order_id INT UNSIGNED NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  quantity SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  unit_price DECIMAL(10,2) NOT NULL,
  PRIMARY KEY (order_id, product_id),
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_items_product FOREIGN KEY (product_id) REFERENCES products (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE reviews (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id INT UNSIGNED NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NULL,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_reviews_customer (customer_id),
  KEY idx_reviews_product (product_id),
  CONSTRAINT fk_reviews_customer FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT fk_reviews_product FOREIGN KEY (product_id) REFERENCES products (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO customers (id, name, email, website, is_active, tier, country, notes, profile, avatar, created_at) VALUES
(1,'Amina Rahimi','amina.rahimi@example.com','https://amina.example.com',1,'pro','IR','Prefers invoices in فارسی. VIP customer since 2026.
Follow up before renewals.','{"locale":"fa-IR","tags":["vip","wholesale"],"marketing":{"email":true,"sms":false}}',X'89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000A49444154789C6300010000050001','2026-01-12 09:24:00'),
(2,'Luca Bianchi','luca.bianchi@example.com','https://luca.example.com/portfolio?ref=demo',1,'free','IT','',NULL,NULL,'2026-01-18 14:10:00'),
(3,'Sofia García','sofia.garcia@example.com',NULL,1,'enterprise','ES','Long-standing partner. Prefers DHL Express shipping and consolidated monthly statements. Contact via email only during August.','{"locale":"es-ES","tags":["partner"],"discount":0.12}',X'89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000A49444154789C630001000005000100000000000000000000000000000000000000000000000000000000000000000000000000000000','2026-02-03 11:42:00'),
(4,'Noah Williams','noah.williams@example.com','https://noah.example.org/',0,'free','GB',NULL,'{"locale":"en-GB","tags":[]}',NULL,'2026-02-14 16:08:00'),
(5,'Yuki Tanaka','yuki.tanaka@example.com','https://yuki.example.jp/shop',1,'pro','JP','日本語のメモ: 配送は午前指定を希望。
Unicode sample: café · naïve · 🚀','{"locale":"ja-JP","tags":["priority"],"points":1280}',NULL,'2026-03-02 08:35:00'),
(6,'Maya Cohen','maya.cohen@example.com','https://maya.example.co.il',1,'enterprise','IL',NULL,'{"locale":"he-IL","tags":["partner","reseller"],"discount":0.18}',X'89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000A49444154789C6300010000050001010101010101010101010101','2026-03-19 19:21:00'),
(7,'Elias Lindqvist','elias.lindqvist@example.com',NULL,0,'free','SE','Account paused after a billing query. See related order history.',NULL,NULL,'2026-04-07 10:05:00'),
(8,'Priya Nair','priya.nair@example.com','https://priya.example.in/catalog',1,'pro','IN','Prefers UPI invoices in English and हिन्दी. Notes with multiple lines:
line two
line three','{"locale":"en-IN","languages":["en","hi"],"tags":["retail"]}',X'89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000A49444154789C63000100000500010202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202','2026-04-25 13:47:00'),
(9,'Mateo Silva','mateo.silva@example.com','',0,'free','BR','','{"locale":"pt-BR","tags":["inactive"]}',NULL,'2026-05-11 15:30:00'),
(10,'Clara Dubois','clara.dubois@example.com','https://clara.example.fr',1,'pro','FR','مرحبا — RTL sample note for testing bidirectional layout and truncation in data cells.','{"locale":"fr-FR","tags":["vip","fragile"]}',NULL,'2026-06-02 09:58:00');
INSERT INTO products (id, sku, name, category, price, stock, is_featured, description, metadata) VALUES
(1,'KB-001','Mechanical Keyboard','Peripherals','129.0',42,1,'Hot-swappable mechanical keyboard with tactile switches, aluminium frame, and detachable USB-C cable. Ships in recycled packaging.','{"warranty_months":24,"colors":["graphite","white"]}'),
(2,'MS-002','Wireless Mouse','Peripherals','49.5',118,0,NULL,'{"warranty_months":12}'),
(3,'MN-003','27-inch Monitor','Displays','329.0',17,1,'27-inch 4K IPS display with USB-C power delivery, 99% sRGB coverage, and a height-adjustable stand for all-day comfort.',NULL),
(4,'DK-004','USB-C Dock','Accessories','189.0',31,1,'Docking station with HDMI, DisplayPort, Gigabit Ethernet, SD reader, and 100 W pass-through charging.','{"ports":["HDMI","DP","USB-C","RJ45"],"power_w":100}'),
(5,'HD-005','Noise Cancelling Headphones','Audio','249.0',24,1,'Over-ear headphones with adaptive noise cancelling, 40-hour battery life, and a travel case. Foldable design.','{"battery_hours":40,"bluetooth":"5.3"}'),
(6,'CM-006','4K Webcam','Video','119.0',56,0,'Compact 4K webcam with auto-focus, dual microphones, and a privacy shutter for remote meetings.','{"resolution":"3840x2160","fps":30}'),
(7,'SS-007','Portable SSD 1TB','Storage','109.0',73,0,'Pocket-sized SSD with USB 3.2 Gen 2 speeds up to 1050 MB/s and shock-resistant casing.','{"capacity_gb":1000,"read_mbps":1050}'),
(8,'LP-008','Desk Lamp','Office','64.0',39,0,'',NULL),
(9,'CH-009','Ergonomic Chair','Office','419.0',8,1,'Adjustable ergonomic chair with lumbar support, breathable mesh back, and five-year warranty. Assembly required.','{"warranty_months":60,"max_weight_kg":120}'),
(10,'MK-010','Desktop Microphone','Audio','139.0',22,0,NULL,'{"polar_pattern":"cardioid"}'),
(11,'HB-011','USB Hub','Accessories','39.0',95,0,'Four-port USB 3.0 hub with individual switches and a compact aluminium body.',NULL),
(12,'ST-012','Monitor Stand','Office','79.0',27,0,NULL,NULL);
INSERT INTO orders (id, customer_id, status, total, created_at) VALUES
(1,1,'pending','91.59','2026-06-05 03:07:00'),
(2,2,'processing','128.68','2026-06-06 06:14:00'),
(3,3,'completed','165.77','2026-06-07 09:21:00'),
(4,4,'cancelled','202.86','2026-06-08 12:28:00'),
(5,5,'shipped','239.95','2026-06-09 15:35:00'),
(6,6,'pending','277.04','2026-06-10 18:42:00'),
(7,7,'processing','313.5','2026-06-11 21:49:00'),
(8,8,'completed','350.59','2026-06-12 00:56:00'),
(9,9,'cancelled','387.68','2026-06-13 03:03:00'),
(10,10,'shipped','424.77','2026-06-14 06:10:00'),
(11,1,'pending','461.86','2026-06-15 09:17:00'),
(12,2,'processing','498.95','2026-06-16 12:24:00'),
(13,3,'completed','56.04','2026-06-17 15:31:00'),
(14,4,'cancelled','92.5','2026-06-18 18:38:00'),
(15,5,'shipped','129.59','2026-06-19 21:45:00'),
(16,6,'pending','166.68','2026-06-20 00:52:00'),
(17,7,'processing','203.77','2026-06-21 03:59:00'),
(18,8,'completed','240.86','2026-06-22 06:06:00'),
(19,9,'cancelled','277.95','2026-06-23 09:13:00'),
(20,10,'shipped','315.04','2026-06-24 12:20:00'),
(21,1,'pending','351.5','2026-06-25 15:27:00'),
(22,2,'processing','388.59','2026-06-26 18:34:00'),
(23,3,'completed','425.68','2026-06-27 21:41:00'),
(24,4,'cancelled','462.77','2026-06-28 00:48:00'),
(25,5,'shipped','499.86','2026-06-29 03:55:00'),
(26,6,'pending','56.95','2026-06-30 06:02:00'),
(27,7,'processing','94.04','2026-06-05 09:09:00'),
(28,8,'completed','130.5','2026-06-06 12:16:00'),
(29,9,'cancelled','167.59','2026-06-07 15:23:00'),
(30,10,'shipped','204.68','2026-06-08 18:30:00'),
(31,1,'pending','241.77','2026-06-09 21:37:00'),
(32,2,'processing','278.86','2026-06-10 00:44:00'),
(33,3,'completed','315.95','2026-06-11 03:51:00'),
(34,4,'cancelled','353.04','2026-06-12 06:58:00'),
(35,5,'shipped','389.5','2026-06-13 09:05:00'),
(36,6,'pending','426.59','2026-06-14 12:12:00');
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES
(1,1,2,'129.0'),
(1,3,3,'329.0'),
(2,2,3,'47.02'),
(2,5,1,'249.0'),
(3,3,1,'329.0'),
(3,7,2,'109.0'),
(4,4,2,'189.0'),
(4,9,3,'419.0'),
(5,5,3,'236.55'),
(5,11,1,'39.0'),
(6,6,1,'119.0'),
(6,1,2,'129.0'),
(7,7,2,'109.0'),
(7,3,3,'329.0'),
(8,8,3,'60.8'),
(8,5,1,'249.0'),
(9,9,1,'419.0'),
(9,7,2,'109.0'),
(10,10,2,'139.0'),
(10,9,3,'419.0'),
(11,11,3,'37.05'),
(12,12,1,'79.0'),
(12,1,2,'129.0'),
(13,1,2,'129.0'),
(13,3,3,'329.0'),
(14,2,3,'47.02'),
(14,5,1,'249.0'),
(15,3,1,'329.0'),
(15,7,2,'109.0'),
(16,4,2,'189.0'),
(16,9,3,'419.0'),
(17,5,3,'236.55'),
(17,11,1,'39.0'),
(18,6,1,'119.0'),
(18,1,2,'129.0'),
(19,7,2,'109.0'),
(19,3,3,'329.0'),
(20,8,3,'60.8'),
(20,5,1,'249.0'),
(21,9,1,'419.0'),
(21,7,2,'109.0'),
(22,10,2,'139.0'),
(22,9,3,'419.0'),
(23,11,3,'37.05'),
(24,12,1,'79.0'),
(24,1,2,'129.0'),
(25,1,2,'129.0'),
(25,3,3,'329.0'),
(26,2,3,'47.02'),
(26,5,1,'249.0'),
(27,3,1,'329.0'),
(27,7,2,'109.0'),
(28,4,2,'189.0'),
(28,9,3,'419.0'),
(29,5,3,'236.55'),
(29,11,1,'39.0'),
(30,6,1,'119.0'),
(30,1,2,'129.0'),
(31,7,2,'109.0'),
(31,3,3,'329.0'),
(32,8,3,'60.8'),
(32,5,1,'249.0'),
(33,9,1,'419.0'),
(33,7,2,'109.0'),
(34,10,2,'139.0'),
(34,9,3,'419.0'),
(35,11,3,'37.05'),
(36,12,1,'79.0'),
(36,1,2,'129.0');
INSERT INTO reviews (id, customer_id, product_id, rating, title, body, is_published, created_at) VALUES
(1,1,1,5,'Excellent keyboard','Tactile and quiet — perfect for long coding sessions.',1,'2026-06-10 10:00:00'),
(2,2,2,4,'Comfortable mouse','',1,'2026-06-11 11:20:00'),
(3,3,3,5,'Great display',' vivid colors and crisp text at 200% scaling.
Unicode: 色彩 · цвет · لون',1,'2026-06-12 12:30:00'),
(4,4,4,3,'Dock gets warm',NULL,0,'2026-06-13 13:40:00'),
(5,5,5,5,'Quiet commute','Noise cancelling works well on trains and flights.',1,'2026-06-14 14:50:00'),
(6,6,6,4,'Solid webcam','Good low-light performance; microphone is average.',1,'2026-06-15 15:00:00'),
(7,7,7,5,'Tiny and fast','Transfers large projects quickly over USB-C.',1,'2026-06-16 16:10:00'),
(8,8,8,2,'Lamp flickers','Might be a defective unit; replacement requested.',0,'2026-06-17 17:20:00'),
(9,9,9,4,'Good chair',NULL,1,'2026-06-18 18:30:00'),
(10,10,10,3,'Decent mic','Works for calls, picks up keyboard noise.',1,'2026-06-19 19:40:00'),
(11,1,4,5,'Very useful hub','Compact and all ports work with my laptop.',1,'2026-06-20 20:50:00'),
(12,5,9,4,'أداء ممتاز','كرسي مريح جداً للعمل الطويل — RTL review text.',1,'2026-06-21 21:00:00');
