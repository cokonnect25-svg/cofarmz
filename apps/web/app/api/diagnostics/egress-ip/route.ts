import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noStore = { 'Cache-Control': 'no-store' };

function hasValidSecret(request: Request) {
  const expected = process.env.EGRESS_DIAGNOSTIC_SECRET;
  const provided = request.headers.get('x-egress-diagnostic-secret');
  if (!expected || !provided) return false;

  const expectedBytes = Buffer.from(expected, 'utf8');
  const providedBytes = Buffer.from(provided, 'utf8');
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

export async function GET(request: Request) {
  if (!hasValidSecret(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore });
  }

  try {
    const response = await fetch('https://api.ipify.org?format=json', {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return NextResponse.json({ error: 'Unable to determine public IP' }, { status: 502, headers: noStore });
    }

    const data: unknown = await response.json();
    if (typeof data !== 'object' || data === null || !('ip' in data) ||
        typeof data.ip !== 'string' || isIP(data.ip) === 0) {
      return NextResponse.json({ error: 'Unable to determine public IP' }, { status: 502, headers: noStore });
    }

    return NextResponse.json({ ip: data.ip }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: 'Unable to determine public IP' }, { status: 502, headers: noStore });
  }
}
