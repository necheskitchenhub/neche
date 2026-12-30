-- Birthday fields for customers (month + year only, immutable after creation).
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_month INT DEFAULT NULL CHECK(birth_month IS NULL OR birth_month BETWEEN 1 AND 12);
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_year INT DEFAULT NULL CHECK(birth_year IS NULL OR birth_year BETWEEN 1900 AND 2100);
CREATE INDEX IF NOT EXISTS users_birth_month_idx ON users(birth_month);
CREATE INDEX IF NOT EXISTS users_birth_year_idx ON users(birth_year);
