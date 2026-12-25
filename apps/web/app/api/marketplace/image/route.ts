import sharp from 'sharp';
import { isMarketplaceImageSource } from '@/lib/marketplace-image';

export const dynamic = 'force-dynamic';

const maxBytes = 10 * 1024 * 1024;
const cacheHeaders = {
  'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000',
};

export async function GET(request: Request) {
  const source = new URL(request.url).searchParams.get('src');
  if (!source || !isMarketplaceImageSource(source)) return new Response(null, { status: 400 });

  try {
    const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok || !response.body) return Response.redirect(source, 307);

    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          return Response.redirect(source, 307);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const original = Buffer.concat(chunks.map(chunk => Buffer.from(chunk)), size);
    const optimized = await sharp(original, { limitInputPixels: 48_000_000 })
      .rotate()
      .resize({ width: 640, height: 640, fit: 'cover', withoutEnlargement: true })
      .webp({ quality: 74, effort: 4 })
      .toBuffer();

    return new Response(new Uint8Array(optimized), {
      headers: {
        ...cacheHeaders,
        'Content-Type': 'image/webp',
        'Content-Length': String(optimized.byteLength),
      },
    });
  } catch {
    return Response.redirect(source, 307);
  }
}
