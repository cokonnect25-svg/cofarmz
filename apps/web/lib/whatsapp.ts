import sql from '@/app/api/utils/sql';
import { categories, type NotificationCategory, type ProductionCategory, type TemplateValues, isProductionCategory, templateComponents, normalizeWhatsAppPhone, sendTemplate } from '@/lib/whatsapp-core';
import { createHash } from 'node:crypto';

export async function enqueueWhatsApp(userId: string, category: (typeof categories)[number], eventKey: string) {
 if (process.env.WHATSAPP_ENABLED !== 'true') return;
 try {
  await sql`INSERT INTO whatsapp_outbox(user_id,category,event_key)
   SELECT p.user_id,${category},${eventKey} FROM whatsapp_preferences p
   WHERE p.user_id=${userId} AND p.opted_in=true
    AND CASE ${category} WHEN 'profile_completion' THEN p.profile_completion
     WHEN 'crop_addition' THEN p.crop_addition ELSE p.nearby_matches END
   ON CONFLICT(user_id,category,event_key) DO NOTHING`;
 } catch { console.error('WhatsApp enqueue failed'); }
}
export async function enqueueWhatsAppEvent(
 category: ProductionCategory, eventKey: string, values: TemplateValues,
 audience: { userId: string } | { followersOf: string } | { groupId: string; excludeUserId?: string } | { everyone: true }
) {
 if (process.env.WHATSAPP_ENABLED !== 'true' || !templateComponents(category, values)) return;
 const userId = 'userId' in audience ? audience.userId : null;
 const creatorId = 'followersOf' in audience ? audience.followersOf : null;
 const groupId = 'groupId' in audience ? audience.groupId : null;
 const excluded = 'excludeUserId' in audience ? audience.excludeUserId || '' : '';
 if (!userId && !creatorId && !groupId && !('everyone' in audience)) return;
 try {
  const payload = sql.json({...values, ...(groupId ? {groupId} : {})});
  const recipients = userId ? sql`p.user_id=${userId}`
   : creatorId ? sql`p.user_id!=${creatorId} AND EXISTS (SELECT 1 FROM follows f
       WHERE f.user_id=p.user_id AND f.following_id=${creatorId} AND f.status='accepted')`
   : groupId ? sql`p.user_id!=${excluded} AND EXISTS (SELECT 1 FROM farmer_fpo_assignments a
       WHERE a.farmer_id=p.user_id AND a.group_id=${groupId} AND can_receive_fpo_message(a.farmer_id,a.group_id))`
   : sql`TRUE`;
  const rollout = rolloutUserIds();
  await sql`INSERT INTO whatsapp_outbox(user_id,category,event_key,template_values)
   SELECT p.user_id,${category},${eventKey},${payload}::jsonb FROM whatsapp_preferences p
   WHERE p.opted_in=true AND ${recipients}
    AND (${process.env.WHATSAPP_ROLLOUT_ALL_OPTED_IN === 'true'} OR p.user_id=ANY(${sql.array(rollout, 25)}::text[]))
   ON CONFLICT(user_id,category,event_key) DO NOTHING`;
 } catch { console.error('WhatsApp event enqueue failed'); }
}
function rolloutUserIds() {
 return (process.env.WHATSAPP_ROLLOUT_USER_IDS || '').split(',').map(value => value.trim()).filter(Boolean);
}
export function matchEventKey(ids: string[], crop: string) {
 return createHash('sha256').update(JSON.stringify([crop.trim().toLowerCase(), [...new Set(ids)].sort()])).digest('hex');
}
export async function enqueueWhatsAppReminders() {
 if (process.env.WHATSAPP_ENABLED !== 'true') return;
 const rollout = rolloutUserIds();
 const [clock] = await sql`SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text AS day,
   EXTRACT(HOUR FROM now() AT TIME ZONE 'Asia/Kolkata')::int AS hour`;
 const rows = await sql`SELECT u.id,u.latitude,u.longitude,u.supplier_types,
   CASE WHEN lower(u.role)='farmer' OR u.role_id=1 THEN 'farmer'
        WHEN lower(u.role)='buyer' OR u.role_id=2 THEN 'buyer' ELSE lower(u.role) END AS role,
   EXISTS(SELECT 1 FROM crops c WHERE c.user_id=u.id) AS has_crops,
   EXISTS(SELECT 1 FROM machinery m WHERE m.owner_id=u.id) AS has_equipment,
   (SELECT string_agg(DISTINCT c.crop_name, ', ' ORDER BY c.crop_name) FROM crops c
    WHERE c.user_id=u.id AND c.expected_yield_date < ${clock.day}::date) AS overdue_crops
   FROM "user" u JOIN whatsapp_preferences p ON p.user_id=u.id
   WHERE p.opted_in=true AND (${process.env.WHATSAPP_ROLLOUT_ALL_OPTED_IN === 'true'}
     OR u.id=ANY(${sql.array(rollout, 25)}::text[]))`;
 for (const u of rows) {
  const audience = {userId:u.id};
  if (u.role === 'farmer' && u.overdue_crops) {
   await enqueueWhatsAppEvent('yield_date_overdue', clock.day, {body:[u.overdue_crops]}, audience);
  }
  if (clock.hour >= 18 && clock.hour < 21 && ['farmer','buyer','supplier'].includes(u.role)) {
   await enqueueWhatsAppEvent('evening_explore', clock.day, {}, audience);
  }
  if (clock.hour < 9 || clock.hour >= 18) continue;
  let reminder: TemplateValues | undefined;
  if (['farmer','buyer'].includes(u.role)) {
   if (!u.has_crops) reminder = {body:['your crops'],button:'user-profile?addCrop=true'};
   else if (u.latitude == null || u.longitude == null) reminder = {body:['your location'],button:'user-profile'};
  } else if (u.role === 'supplier') {
   const types = Array.isArray(u.supplier_types) ? u.supplier_types : [];
   if (!u.has_crops && (!types.length || types.includes('commodities'))) {
    reminder = {body:['the crops you supply'],button:'user-profile?addCrop=true'};
   } else if (!u.has_equipment && (!types.length || types.includes('equipment'))) {
    reminder = {body:['the equipment you supply'],button:'rent-machinery'};
   }
  }
  if (reminder) await enqueueWhatsAppEvent('profile_listing_reminder', clock.day, reminder, audience);
 }
}
function readTemplateValues(value: unknown): TemplateValues {
 // Older rows may contain a JSON string inside the JSONB column.
 if (typeof value === 'string') {
  try { value = JSON.parse(value); } catch { return {}; }
 }
 return value && typeof value === 'object' && !Array.isArray(value) ? value as TemplateValues : {};
}
export async function processWhatsAppQueue() {
 if (process.env.WHATSAPP_ENABLED !== 'true') return { disabled: true };
 const connection = await sql.reserve();
 let locked = false;
 const counts = { accepted: 0, simulated: 0, skipped: 0 };
 try {
  const [lock] = await connection`SELECT pg_try_advisory_lock(74621,20) AS acquired`;
  locked = lock.acquired;
  if (!locked) return { busy: true };
  // A worker crash after dispatch is ambiguous: quarantine instead of resending.
  await sql`UPDATE whatsapp_outbox SET status='unknown',error_code='worker_interrupted',sent_at=now()
   WHERE status='sending' AND next_attempt_at < now()-interval '10 minutes'`;
  // Persisted webhooks also cover callbacks that arrived before send commit.
  await sql`UPDATE whatsapp_outbox o SET status=e.status,status_at=e.occurred_at,error_code=e.error_code
   FROM (SELECT DISTINCT ON(message_id) message_id,status,occurred_at,error_code
    FROM whatsapp_status_events ORDER BY message_id,
     CASE status WHEN 'read' THEN 3 WHEN 'delivered' THEN 2 ELSE 1 END DESC,occurred_at DESC) e
   WHERE o.message_id=e.message_id AND o.status!='read'
    AND (o.status!='delivered' OR e.status='read') AND (o.status_at IS NULL OR o.status_at<=e.occurred_at)`;
  const rows = await sql`SELECT id,user_id,category,event_key,template_values FROM whatsapp_outbox
   WHERE status='pending' AND next_attempt_at<=now() ORDER BY id LIMIT 10`;
  for (const row of rows) {
   const claimed = await sql`UPDATE whatsapp_outbox SET status='sending',next_attempt_at=now()
    WHERE id=${row.id} AND status='pending' RETURNING id`;
   if (!claimed.length) continue;
   await sql.begin(async tx => {
    // Consent updates use the same row lock, serializing opt-out with dispatch.
    const [p] = await tx`SELECT p.*,u.phone AS registered_phone,u.latitude,u.longitude,
      EXISTS(SELECT 1 FROM crops c WHERE c.user_id=u.id) AS has_crops
      FROM whatsapp_preferences p JOIN "user" u ON u.id=p.user_id WHERE p.user_id=${row.user_id} FOR UPDATE OF p`;
    const category = row.category as NotificationCategory;
    const phone = normalizeWhatsAppPhone(p?.registered_phone);
    let values = readTemplateValues(row.template_values);
    const preference = category === 'crop_match' ? 'nearby_matches'
     : category === 'profile_listing_reminder'
       ? (values.button === 'user-profile?addCrop=true' ? 'crop_addition' : 'profile_completion')
       : !isProductionCategory(category) ? category : null;
    if (!p?.opted_in || (preference !== null && !p[preference]) || !phone || phone !== p.phone ||
      (category==='profile_completion' && p.latitude!=null && p.longitude!=null) ||
      (category==='crop_addition' && p.has_crops)) {
      await tx`UPDATE whatsapp_outbox SET status='cancelled' WHERE id=${row.id}`;
      counts.skipped++; return;
    }
    const allowlist = rolloutUserIds();
    if (process.env.WHATSAPP_ROLLOUT_ALL_OPTED_IN !== 'true' && !allowlist.includes(row.user_id)) { await tx`UPDATE whatsapp_outbox SET status='pending',next_attempt_at=now()+interval '1 hour' WHERE id=${row.id}`; counts.skipped++; return; }
    if (process.env.WHATSAPP_DRY_RUN !== 'false') { await tx`UPDATE whatsapp_outbox SET status='pending',next_attempt_at=now()+interval '1 hour' WHERE id=${row.id}`; counts.simulated++; return; }
    if ((!isProductionCategory(category) && !categories.every(c => process.env['WHATSAPP_TEMPLATE_' + c.toUpperCase()])) || process.env.WHATSAPP_TEMPLATES_APPROVED !== 'true') { await tx`UPDATE whatsapp_outbox SET status='pending',next_attempt_at=now()+interval '1 hour' WHERE id=${row.id}`; return; }
    if (category === 'fpo_group_update') {
     const [membership] = await tx`SELECT EXISTS(SELECT 1 FROM farmer_fpo_assignments a
       WHERE a.farmer_id=${row.user_id} AND a.group_id=${values.groupId || null}
       AND can_receive_fpo_message(a.farmer_id,a.group_id)) AS allowed`;
     if (!membership?.allowed) {
      await tx`UPDATE whatsapp_outbox SET status='cancelled' WHERE id=${row.id}`;
      counts.skipped++; return;
     }
    }
    if (category === 'yield_date_overdue' || category === 'profile_listing_reminder' || category === 'evening_explore') {
     const [current] = await tx`SELECT lower(u.role) AS role,u.role_id,u.latitude,u.longitude,u.supplier_types,
       ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text AS day,
       EXTRACT(HOUR FROM now() AT TIME ZONE 'Asia/Kolkata')::int AS hour,
       EXISTS(SELECT 1 FROM crops c WHERE c.user_id=u.id) AS has_crops,
       EXISTS(SELECT 1 FROM machinery m WHERE m.owner_id=u.id) AS has_equipment,
       (SELECT string_agg(DISTINCT c.crop_name, ', ' ORDER BY c.crop_name) FROM crops c
         WHERE c.user_id=u.id AND c.expected_yield_date < (now() AT TIME ZONE 'Asia/Kolkata')::date) AS overdue_crops
       FROM "user" u WHERE u.id=${row.user_id}`;
     const farmer = current?.role === 'farmer' || current?.role_id === 1;
     const buyer = current?.role === 'buyer' || current?.role_id === 2;
     const supplier = current?.role === 'supplier';
     const supplierTypes = Array.isArray(current?.supplier_types) ? current.supplier_types : [];
     const listingNeeds: Record<string, boolean> = {
      'your crops': (farmer || buyer) && !current?.has_crops,
      'your location': (farmer || buyer) && (current?.latitude == null || current?.longitude == null),
      'the crops you supply': supplier && !current?.has_crops && (!supplierTypes.length || supplierTypes.includes('commodities')),
      'the equipment you supply': supplier && !current?.has_equipment && (!supplierTypes.length || supplierTypes.includes('equipment')),
     };
     const applicable = current?.day === row.event_key && (
      category === 'yield_date_overdue' ? farmer && Boolean(current.overdue_crops)
       : category === 'evening_explore' ? (farmer || buyer || supplier) && current.hour >= 18 && current.hour < 21
       : current.hour >= 9 && current.hour < 18 && listingNeeds[values.body?.[0] || ''] === true
     );
     if (!applicable) {
      await tx`UPDATE whatsapp_outbox SET status='cancelled' WHERE id=${row.id}`;
      counts.skipped++; return;
     }
     if (category === 'yield_date_overdue') values = {body:[current.overdue_crops]};
    }
    const [usage] = await tx`SELECT
     count(*) FILTER(WHERE user_id=${row.user_id} AND sent_at>now()-interval '7 days'
      AND category IN ('profile_completion','crop_addition','nearby_matches','profile_listing_reminder','evening_explore'))::int AS user_count,
     count(*) FILTER(WHERE sent_at>now()-interval '24 hours')::int AS total_count
     FROM whatsapp_outbox WHERE status IN ('accepted','sent','delivered','read','unknown','failed')`;
    const cap = Math.max(1,Math.min(100,Number(process.env.WHATSAPP_DAILY_CAP) || 20));
    if ((['profile_completion','crop_addition','nearby_matches','profile_listing_reminder','evening_explore'].includes(category) && usage.user_count>=1) || usage.total_count>=cap) { await tx`UPDATE whatsapp_outbox SET status='pending',next_attempt_at=now()+interval '1 day' WHERE id=${row.id}`; return; }
    await tx`UPDATE whatsapp_outbox SET status='sending',attempts=attempts+1,next_attempt_at=now() WHERE id=${row.id}`;
    const result = await sendTemplate(phone,category,undefined,values);
    if (result.kind==='accepted') {
     await tx`UPDATE whatsapp_outbox SET status='accepted',message_id=${result.id},sent_at=now(),error_code=NULL WHERE id=${row.id}`;
     counts.accepted++;
    } else if (result.kind==='retry') {
     await tx`UPDATE whatsapp_outbox SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'pending' END,
      next_attempt_at=now()+${result.delay}*interval '1 second',error_code=${result.code} WHERE id=${row.id}`;
    } else {
     await tx`UPDATE whatsapp_outbox SET status=${result.kind==='configuration'?'pending':result.kind},
      next_attempt_at=now()+interval '1 hour',error_code=${'code' in result ? result.code! : result.kind},
      sent_at=CASE WHEN ${result.kind==='unknown'} THEN now() ELSE sent_at END WHERE id=${row.id}`;
    }
   });
  }
  return counts;
 } finally { try { if (locked) await connection`SELECT pg_advisory_unlock(74621,20)`; } finally { connection.release(); } }
}
