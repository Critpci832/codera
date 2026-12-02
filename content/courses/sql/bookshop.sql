-- CODERA sample database: an online bookshop
CREATE TABLE authors (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  country TEXT,
  born INTEGER
);
CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  author_id INTEGER REFERENCES authors(id),
  genre TEXT NOT NULL,
  price REAL NOT NULL,
  published INTEGER,
  stock INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE,
  city TEXT,
  joined TEXT NOT NULL
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  ordered_at TEXT NOT NULL,
  status TEXT NOT NULL
);
CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  book_id INTEGER NOT NULL REFERENCES books(id),
  qty INTEGER NOT NULL,
  unit_price REAL NOT NULL,
  PRIMARY KEY (order_id, book_id)
);

INSERT INTO authors VALUES
  (1, 'Octavia Butler', 'USA', 1947),
  (2, 'Chinua Achebe', 'Nigeria', 1930),
  (3, 'Ursula K. Le Guin', 'USA', 1929),
  (4, 'Haruki Murakami', 'Japan', 1949),
  (5, 'Chimamanda Ngozi Adichie', 'Nigeria', 1977),
  (6, 'Terry Pratchett', 'UK', 1948),
  (7, 'Isabel Allende', 'Chile', 1942),
  (8, 'Ann Leckie', 'USA', 1966);

INSERT INTO books VALUES
  (1, 'Kindred', 1, 'sci-fi', 9.99, 1979, 12),
  (2, 'Parable of the Sower', 1, 'sci-fi', 10.99, 1993, 4),
  (3, 'Things Fall Apart', 2, 'literary', 8.50, 1958, 20),
  (4, 'The Left Hand of Darkness', 3, 'sci-fi', 11.25, 1969, 0),
  (5, 'A Wizard of Earthsea', 3, 'fantasy', 7.99, 1968, 15),
  (6, 'Norwegian Wood', 4, 'literary', 9.50, 1987, 7),
  (7, 'Kafka on the Shore', 4, 'literary', 12.00, 2002, 3),
  (8, 'Half of a Yellow Sun', 5, 'literary', 10.50, 2006, 9),
  (9, 'Americanah', 5, 'literary', 11.99, 2013, 0),
  (10, 'Guards! Guards!', 6, 'fantasy', 8.99, 1989, 25),
  (11, 'Small Gods', 6, 'fantasy', 8.99, 1992, 6),
  (12, 'Mort', 6, 'fantasy', 7.50, 1987, 11),
  (13, 'The House of the Spirits', 7, 'literary', 13.50, 1982, 2),
  (14, 'Ancillary Justice', 8, 'sci-fi', 10.00, 2013, 8),
  (15, 'The Dispossessed', 3, 'sci-fi', 9.75, 1974, 5),
  (16, 'Untitled Draft', NULL, 'literary', 5.00, NULL, 1);

INSERT INTO customers VALUES
  (1, 'Amara Okafor', 'amara@example.com', 'Lagos', '2024-01-15'),
  (2, 'Ben Carter', 'ben@example.com', 'Leeds', '2024-02-03'),
  (3, 'Chen Wei', 'chen@example.com', 'London', '2024-02-20'),
  (4, 'Dana Silva', NULL, 'Lisbon', '2024-03-11'),
  (5, 'Eve Martin', 'eve@example.com', 'London', '2024-04-01'),
  (6, 'Femi Adeyemi', 'femi@example.com', 'Lagos', '2024-05-19'),
  (7, 'Grace Kim', 'grace@example.com', 'Seoul', '2024-06-07'),
  (8, 'Hugo Weber', 'hugo@example.com', NULL, '2024-07-23'),
  (9, 'Isla Brown', 'isla@example.com', 'Leeds', '2024-09-02'),
  (10, 'Jon Park', 'jon@example.com', 'Seoul', '2024-11-30');

INSERT INTO orders VALUES
  (1, 1, '2024-03-01', 'delivered'),
  (2, 2, '2024-03-05', 'delivered'),
  (3, 1, '2024-04-12', 'delivered'),
  (4, 3, '2024-04-18', 'cancelled'),
  (5, 5, '2024-05-02', 'delivered'),
  (6, 3, '2024-06-21', 'delivered'),
  (7, 6, '2024-07-07', 'shipped'),
  (8, 7, '2024-08-15', 'delivered'),
  (9, 2, '2024-09-09', 'delivered'),
  (10, 5, '2024-10-10', 'shipped'),
  (11, 1, '2024-11-11', 'pending'),
  (12, 9, '2024-12-01', 'pending'),
  (13, 7, '2024-12-12', 'delivered'),
  (14, 6, '2024-12-20', 'cancelled');

INSERT INTO order_items VALUES
  (1, 1, 1, 9.99), (1, 3, 2, 8.50),
  (2, 10, 1, 8.99), (2, 11, 1, 8.99), (2, 12, 1, 7.50),
  (3, 8, 1, 10.50),
  (4, 6, 1, 9.50),
  (5, 5, 3, 7.99), (5, 14, 1, 10.00),
  (6, 2, 1, 10.99), (6, 15, 1, 9.75),
  (7, 3, 1, 8.50), (7, 9, 2, 11.99),
  (8, 7, 1, 12.00), (8, 6, 1, 9.50), (8, 13, 1, 13.50),
  (9, 10, 2, 8.99),
  (10, 1, 1, 9.99), (10, 14, 2, 10.00),
  (11, 4, 1, 11.25),
  (12, 12, 4, 7.50),
  (13, 5, 1, 7.99), (13, 7, 1, 12.00),
  (14, 8, 1, 10.50);
