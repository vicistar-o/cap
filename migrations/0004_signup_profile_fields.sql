-- Mobile-first signup identity fields (gender, birth year/month, state of residence)
-- All nullable for seamless backward compatibility with existing launch-circle rows.

ALTER TABLE members ADD COLUMN gender TEXT CHECK (gender IN ('female', 'male'));
ALTER TABLE members ADD COLUMN birth_year INTEGER;
ALTER TABLE members ADD COLUMN birth_month INTEGER CHECK (birth_month BETWEEN 1 AND 12);
ALTER TABLE members ADD COLUMN state_of_residence TEXT;
