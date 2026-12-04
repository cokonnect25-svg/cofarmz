# CoFarmz WhatsApp notifications

## Production configuration

Apply `migrations/20261020_whatsapp_notifications.sql` if the original WhatsApp schema is absent, then apply `migrations/20261204_whatsapp_production_templates.sql`. The second migration keeps existing consent and outbox history and adds storage for template arguments.

Use `whatsapp.env.example` in the Cloud Run backend runtime configuration. Use Secret Manager for `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, and `WHATSAPP_SCHEDULER_SECRET`. Set the production Meta Phone Number ID, supported Graph API version, and template language `en` for the English templates.

The code defaults to the following template names. Each can be overridden by setting `WHATSAPP_TEMPLATE_<EVENT>` in uppercase.

| Template | CoFarmz trigger |
| --- | --- |
| `cofarmz_direct_message_alert` | Direct message |
| `cofarmz_booking_request` | Reservation creation |
| `cofarmz_booking_status` | Reservation status change or auto-cancellation |
| `cofarmz_role_change_decision` | Role change review |
| `cofarmz_follow_request` | New follow request |
| `cofarmz_followed_member_update` | Crop, crop-waste, equipment, post, or reel published by a followed account |
| `cofarmz_crop_match` | Crop saved with nearby opposite-role matches |
| `cofarmz_social_like` | Post, reel, or comment like |
| `cofarmz_social_comment` | Post or reel comment |
| `cofarmz_social_reply` | Reply to a post or reel comment |
| `cofarmz_social_mention` | Mention in a post or reel comment |
| `cofarmz_global_announcement` | First delivery of a global announcement |
| `cofarmz_fpo_group_update` | Group chat or announcement delivery to eligible FPO members |
| `cofarmz_yield_date_overdue` | Scheduled check for overdue farmer crop dates |
| `cofarmz_profile_listing_reminder` | Scheduled daytime check for missing location, crops, or equipment |
| `cofarmz_evening_explore` | Scheduled 18:00?20:59 India time invitation |

Use approved templates with the production HTTPS origin on URL buttons. Dynamic URLs must have one trailing parameter. The sender submits a URL suffix such as `usr_204` or `posts?postId=81` for button index zero, separately from body parameters.

For the direct-message button, use `https://cofarmz.com/open?path=%2Fmessages&ownerId={{1}}`. The app resolves this link to the conversation with the sender. The approved button must be a dynamic website URL.

## Webhook and dispatch

- Configure Meta's `messages` webhook at `/api/whatsapp/webhook`. Signed POST requests record status updates and process STOP replies.
- Schedule an HTTPS POST to `/api/whatsapp/process` every 15 minutes. Send `x-scheduler-secret` with the configured scheduler secret. This endpoint also builds scheduled WhatsApp reminders without requiring a device push token.
- After checking template approval, set `WHATSAPP_ENABLED=true` and `WHATSAPP_TEMPLATES_APPROVED=true`. Keep `WHATSAPP_DRY_RUN=true` for the initial queue check. Dry-run defers eligible queued messages for one hour without sending.
- Set `WHATSAPP_ROLLOUT_USER_IDS` to internal CoFarmz user IDs for an allowlisted rollout. Set `WHATSAPP_ROLLOUT_ALL_OPTED_IN=true` to allow all eligible opted-in accounts with the matching registered phone. The default with a blank allowlist sends to nobody.
- Set `WHATSAPP_DRY_RUN=false` after verifying the rollout and checking the queue. The global daily cap defaults to 20. Profile and evening marketing reminders share a seven-day frequency cap. Other events use the global cap.

## Reliability and operations

Unique `(user_id,category,event_key)` prevents duplicate events across repeated enqueue attempts. Scheduled reminders are keyed by India calendar day and rechecked before delivery. Match keys hash the crop and sorted distinct matched IDs, so re-saving an unchanged list does not generate a new event; counterpart updates are keyed by source user/crop. Frequencies may defer otherwise distinct events.

Only explicit throttling/transient rejection is retried, up to three attempts, with Retry-After when available or a five-minute delay. Network loss, 5xx or an unidentifiable successful response is `unknown`, never automatically resent, because Meta's messages endpoint does not provide a send idempotency key. Dispatch claims are committed before the API call; interrupted workers quarantine claims after ten minutes. This favors avoiding duplicate charged messages and can skip a notification after an interrupted pre-send claim. Investigate unknown rows manually before any replay. Permanent API failures are terminal; configuration failures wait an hour. Disabling the integration stops queue dispatch.

Delivery callbacks are signature-checked, deduplicated into status events, and reconciled to outbox rows on each worker pass, including callbacks arriving before send commit. Delivered/read statuses are never downgraded by older callbacks. Failed delivery is tracked without automatically resending. Logs use generic failures or numeric error codes, not tokens, phone numbers, API bodies or message text. Restrict database access; preferences contain phone numbers. Define a retention/archive policy for old outbox/status rows before high-volume rollout; no destructive purge is included.

Useful operator checks: aggregate outbox counts by status/category/error_code, accepted/delivered/read rates, unknown dispatches, scheduler failures and daily usage. Do not expose these tables through public APIs.

## Validation and limits

Run `npm run test:whatsapp`. It uses mocked HTTP and an in-memory SQL adapter: success payloads, API rejection/throttling, timeout quarantine, duplicate prevention, opt-out, changed number, category preference, allowlist, dry-run, frequency caps, retry exhaustion, webhook signatures/STOP, legacy CTA routing, production body and URL parameters, and FCM failure isolation. It never contacts Meta or a database. These are not PostgreSQL transaction/concurrency integration tests. Stage-test migration syntax, actual concurrency/locking, webhook ordering, all login methods, Android installed/uninstalled fallback and Meta delivery before rollout.

Repository TypeScript checking currently reports pre-existing errors in admin/profile, digital-fpos conversations, machinery-list, nearby-farmers, rent-machinery and top-picks. No errors were reported in the new WhatsApp files. ESLint has no existing configuration. Production approval, real credentials, verified template approvals, migration application, signed live callbacks and device tests remain external prerequisites.
