const legacyMediaRoot = 'https://pub-65dc9b1c529c45e6a5f2e75c9a74fc49.r2.dev';

const mediaRoots = [
  process.env.CLOUDFLARE_R2_PUBLIC_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_URL,
  legacyMediaRoot,
].filter((root): root is string => Boolean(root))
  .map(root => root.replace(/\/+$/, ''));

export function isMarketplaceImageSource(source: string) {
  return mediaRoots.some(root =>
    root.startsWith('https://') &&
    source.startsWith(`${root}/`) &&
    /^images\/[a-f0-9-]{36}\.(?:jpe?g|png|webp|gif|avif|heic)$/i.test(source.slice(root.length + 1))
  );
}
