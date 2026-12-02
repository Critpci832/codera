-- CODERA sample database: a small company
CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  budget INTEGER NOT NULL
);
CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  department_id INTEGER REFERENCES departments(id),
  manager_id INTEGER REFERENCES employees(id),
  salary INTEGER NOT NULL,
  hired TEXT NOT NULL
);
CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  department_id INTEGER REFERENCES departments(id)
);
CREATE TABLE assignments (
  employee_id INTEGER REFERENCES employees(id),
  project_id INTEGER REFERENCES projects(id),
  hours INTEGER NOT NULL,
  PRIMARY KEY (employee_id, project_id)
);

INSERT INTO departments VALUES (1, 'Engineering', 900000), (2, 'Sales', 400000), (3, 'Support', 250000), (4, 'Research', 300000);

INSERT INTO employees VALUES
  (1, 'Maya Patel', 1, NULL, 120000, '2018-04-01'),
  (2, 'Leo Novak', 1, 1, 95000, '2019-09-15'),
  (3, 'Sara Ito', 1, 1, 98000, '2020-01-06'),
  (4, 'Omar Haddad', 1, 2, 72000, '2022-03-21'),
  (5, 'Nina Rossi', 2, NULL, 88000, '2017-11-30'),
  (6, 'Tom Becker', 2, 5, 61000, '2021-06-14'),
  (7, 'Ana Lima', 2, 5, 64000, '2023-02-01'),
  (8, 'Kofi Mensah', 3, NULL, 70000, '2019-05-20'),
  (9, 'Lily Chen', 3, 8, 48000, '2022-08-08'),
  (10, 'Raj Singh', 3, 8, 48000, '2024-01-15'),
  (11, 'Eva Novak', NULL, NULL, 55000, '2024-06-01');

INSERT INTO projects VALUES (1, 'Website rebuild', 1), (2, 'Mobile app', 1), (3, 'Q4 campaign', 2), (4, 'Help centre', 3), (5, 'Quantum widgets', 4);

INSERT INTO assignments VALUES
  (2, 1, 120), (3, 1, 80), (4, 1, 60), (3, 2, 140), (4, 2, 90),
  (6, 3, 100), (7, 3, 110), (9, 4, 70), (10, 4, 30), (1, 2, 20);
