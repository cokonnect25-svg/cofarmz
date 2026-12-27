BEGIN;
ALTER TABLE fpo_group_chat ADD COLUMN IF NOT EXISTS media_url TEXT;
ALTER TABLE fpo_group_chat ADD COLUMN IF NOT EXISTS media_type VARCHAR(10);
ALTER TABLE fpo_group_chat ADD COLUMN IF NOT EXISTS file_name TEXT;
ALTER TABLE fpo_group_chat ADD COLUMN IF NOT EXISTS file_size BIGINT;
CREATE INDEX IF NOT EXISTS fpo_group_chat_media ON fpo_group_chat(group_id, created_at DESC) WHERE media_url IS NOT NULL;
COMMIT;
