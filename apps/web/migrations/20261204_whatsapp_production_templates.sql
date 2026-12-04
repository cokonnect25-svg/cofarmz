BEGIN;
ALTER TABLE whatsapp_outbox
 ADD COLUMN IF NOT EXISTS template_values JSONB NOT NULL DEFAULT '{}'::jsonb,
 DROP CONSTRAINT IF EXISTS whatsapp_outbox_category_check;
ALTER TABLE whatsapp_outbox ADD CONSTRAINT whatsapp_outbox_category_check
 CHECK (category IN ('profile_completion', 'crop_addition', 'nearby_matches', 'direct_message_alert', 'booking_request', 'booking_status', 'role_change_decision', 'follow_request', 'followed_member_update', 'crop_match', 'social_like', 'social_comment', 'social_reply', 'social_mention', 'global_announcement', 'fpo_group_update', 'yield_date_overdue', 'profile_listing_reminder', 'evening_explore'));
COMMIT;
