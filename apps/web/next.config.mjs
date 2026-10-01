import createNextIntlPlugin from 'next-intl/plugin';

// Plain `.mjs`, so no TypeScript syntax here. A `import type { NextConfig } from
// 'next'` line parses fine in a .ts file and throws "Unexpected token '{'" at
// config load — which Next reports as a generic config error, not a syntax
// error, so it costs real time to diagnose.
const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Stable since 15.5 — it used to live under `experimental`.
  typedRoutes: true,
  images: {
    formats: ['image/avif', 'image/webp'],
    // An allowlist, not a wildcard. An open-ended remote loader lets our own
    // infrastructure fetch any URL on request, including from inside the VPC.
    remotePatterns: [],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
      {
        // Only the authenticated surface is uncacheable. A blanket no-store here
        // would throw away the SEO and edge-caching this app exists for.
        source: '/:locale(en|hi|te|ta|kn|ml|bn|mr|zh|ms)/(account|bookings|wallet|messages)',
        headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
