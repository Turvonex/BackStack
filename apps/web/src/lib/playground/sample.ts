/** Lesson 07's books table, shared with the bookshop database. */
export const BOOKS_SQL = `
CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  year INTEGER
);
INSERT INTO books (id, title, author, year) VALUES
  (1, 'Pather Panchali', 'Bibhutibhushan Bandyopadhyay', 1929),
  (2, 'Gitanjali', 'Rabindranath Tagore', 1910),
  (3, 'Lajja', 'Taslima Nasrin', 1993);
`;

/** The playground's sample database: users, their posts and their orders, plus lesson 07's books. */
export const SAMPLE_SQL = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_DATE
);
INSERT INTO users (id, name, email, created_at) VALUES
  (1, 'Rafi', 'rafi@example.com', '2026-01-04'),
  (2, 'demo', 'demo@example.com', '2026-01-09'),
  (3, 'acme_admin', 'admin@acme.example.com', '2026-02-11'),
  (4, 'acme_sales', 'sales@acme.example.com', '2026-02-20'),
  (5, 'globex_dev', 'dev@globex.example.com', '2026-03-02'),
  (6, 'globex_qa', 'qa@globex.example.com', '2026-03-15'),
  (7, 'night_owl', 'owl@example.com', '2026-04-01'),
  (8, 'early_bird', 'bird@example.com', '2026-04-18');

CREATE TABLE posts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0
);
INSERT INTO posts (id, user_id, title, published) VALUES
  (1, 1, 'Why indexes matter', 1),
  (2, 1, 'Joins without fear', 1),
  (3, 1, 'Draft: window functions', 0),
  (4, 2, 'Hello, BackStack', 1),
  (5, 3, 'Acme launch notes', 1),
  (6, 3, 'Acme pricing (draft)', 0),
  (7, 4, 'Quarter in review', 1),
  (8, 5, 'Globex API changelog', 1),
  (9, 5, 'Rate limits explained', 1),
  (10, 6, 'Testing checklist', 0),
  (11, 7, 'Late-night debugging', 1),
  (12, 8, 'Morning standup tips', 1);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  total_cents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'refunded')),
  created_at TEXT NOT NULL
);
INSERT INTO orders (id, user_id, total_cents, status, created_at) VALUES
  (1, 1, 500, 'paid', '2026-01-05'),
  (2, 1, 1500, 'paid', '2026-02-01'),
  (3, 2, 500, 'refunded', '2026-01-10'),
  (4, 3, 9900, 'paid', '2026-02-12'),
  (5, 3, 9900, 'paid', '2026-03-12'),
  (6, 4, 2500, 'pending', '2026-02-21'),
  (7, 5, 4900, 'paid', '2026-03-03'),
  (8, 5, 4900, 'paid', '2026-04-03'),
  (9, 5, 4900, 'pending', '2026-05-03'),
  (10, 6, 1200, 'paid', '2026-03-16'),
  (11, 7, 300, 'paid', '2026-04-02'),
  (12, 7, 300, 'refunded', '2026-04-05'),
  (13, 8, 750, 'paid', '2026-04-19'),
  (14, 8, 750, 'paid', '2026-05-19'),
  (15, 2, 2000, 'pending', '2026-05-30');

${BOOKS_SQL}`;
