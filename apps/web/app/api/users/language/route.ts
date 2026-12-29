import { requireActor, fpoError } from '@/lib/fpo-access';
import sql from '@/app/api/utils/sql';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const SUPPORTED_LANGUAGES = new Set(['en', 'hi', 'te', 'ta', 'kn', 'mr', 'gu', 'pa', 'bn', 'ml', 'ur']);

async function ensureLanguageColumn() {
  await sql`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(8) NOT NULL DEFAULT 'en'`;
}

export async function GET(request: Request) {
  try {
    const actor = await requireActor(request);
    await ensureLanguageColumn();
    const [user] = await sql`SELECT preferred_language FROM "user" WHERE id=${actor.id} LIMIT 1`;
    return NextResponse.json({ language: user?.preferred_language || 'en' });
  } catch (error) {
    return fpoError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const actor = await requireActor(request);
    const body = await request.json();
    const language = String(body.language || '');
    if (!SUPPORTED_LANGUAGES.has(language)) {
      return NextResponse.json({ error: 'Unsupported language' }, { status: 400 });
    }
    await ensureLanguageColumn();
    await sql`UPDATE "user" SET preferred_language=${language} WHERE id=${actor.id}`;
    return NextResponse.json({ ok: true, language });
  } catch (error) {
    return fpoError(error);
  }
}
