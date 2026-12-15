import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noStore = { 'Cache-Control': 'no-store' };
const dataGovResource = 'https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070';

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

  if (new URL(request.url).searchParams.get('check') === 'data-gov') {
    return checkDataGov();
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

async function checkDataGov() {
  const apiKey = process.env.DATA_GOV_IN_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { status: null, success: false, error: 'Data.gov.in API key is not configured' },
      { headers: noStore },
    );
  }

  const url = new URL(dataGovResource);
  url.search = new URLSearchParams({
    'api-key': apiKey,
    format: 'json',
    limit: '1',
  }).toString();

  try {
    const response = await fetch(url, {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const error = response.status === 403
        ? 'Data.gov.in rejected the request; check key authorization or source IP allowlisting'
        : response.status === 429
          ? 'Data.gov.in rate limit exceeded'
          : 'Data.gov.in request failed';
      return NextResponse.json(
        { status: response.status, success: false, error },
        { headers: noStore },
      );
    }

    const data: unknown = await response.json();
    if (typeof data !== 'object' || data === null) {
      return NextResponse.json(
        { status: response.status, success: false, error: 'Data.gov.in returned an invalid response' },
        { headers: noStore },
      );
    }

    const records = 'records' in data && Array.isArray(data.records) ? data.records : null;
    const success = 'status' in data && data.status === 'ok' && records !== null;
    return NextResponse.json(
      {
        status: response.status,
        success,
        ...(records === null ? {} : { recordCount: records.length }),
        ...(success ? {} : { error: 'Data.gov.in returned an invalid response' }),
      },
      { headers: noStore },
    );
  } catch {
    return NextResponse.json(
      { status: null, success: false, error: 'Data.gov.in request timed out or could not be completed' },
      { headers: noStore },
    );
  }
}
