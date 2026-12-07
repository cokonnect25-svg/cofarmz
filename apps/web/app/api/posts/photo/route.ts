import sharp from 'sharp';
import { isPostPhotoSource } from '@/lib/post-photo';

export const dynamic = 'force-dynamic';

const maxBytes = 10 * 1024 * 1024;

export async function GET(request: Request) {
  const source = new URL(request.url).searchParams.get('src');
  if (!source || !isPostPhotoSource(source)) return new Response(null, { status: 400 });

  try {
    const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok || !response.body) return Response.redirect(source, 307);

    const chunks = [];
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

    const original = Buffer.concat(chunks, size);
    const image = sharp(original, { limitInputPixels: 48_000_000, animated: true });
    const metadata = await image.metadata();
    if ((metadata.pages ?? 1) > 1) return Response.redirect(source, 307);

    const optimized = await image.rotate()
      .resize({ width: 1440, height: 1440, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    if (optimized.byteLength >= size) return Response.redirect(source, 307);
    return new Response(new Uint8Array(optimized), {
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=86400, s-maxage=604800',
      },
    });
  } catch {
    return Response.redirect(source, 307);
  }
}
