-- Migration 0011: Bank index optimization and punctuation-clean account_name_norm

-- 1. Normalize stored bank_code and account_number so queries use B-tree indexes directly without TRIM()
UPDATE members
SET bank_code = TRIM(bank_code),
    account_number = TRIM(account_number)
WHERE bank_code IS NOT NULL OR account_number IS NOT NULL;

-- 2. Direct B-tree index on members(account_number) for O(log N) bank checks (no full table scans)
CREATE INDEX IF NOT EXISTS idx_members_account_number ON members(account_number);

-- 3. Re-normalize historical account_name_norm stripping punctuation to match JS normalizeAccountName()
UPDATE member_bank_history
SET bank_code = TRIM(bank_code),
    account_number = TRIM(account_number),
    account_name_norm = UPPER(
      REPLACE(
        REPLACE(
          REPLACE(
            REPLACE(
              REPLACE(
                REPLACE(TRIM(COALESCE(account_name, '')), ' ', ''),
              '-', ''),
            ',', ''),
          '.', ''),
        '''', ''),
      '/', '')
    );
