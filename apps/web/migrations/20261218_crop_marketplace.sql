ALTER TABLE crops
  ADD COLUMN IF NOT EXISTS is_harvested BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_marketplace_listed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_marketplace_sold BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS marketplace_quantity NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS marketplace_unit VARCHAR(20),
  ADD COLUMN IF NOT EXISTS marketplace_comment TEXT;

CREATE INDEX IF NOT EXISTS crops_marketplace_active_idx
  ON crops (created_at DESC)
  WHERE is_marketplace_listed = TRUE AND is_harvested = TRUE AND is_marketplace_sold = FALSE;
