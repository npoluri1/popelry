/**
 * Admin console config.
 *
 * Two rules here are load-bearing:
 *
 * 1. The app is never indexed. An operations console that a search engine can
 *    find is a data leak with a slow fuse.
 * 2. Nothing is cacheable. This surface holds expert payouts, complaint detail
 *    and user records. There is no reason for any cache, CDN or browser to hold
 *    a copy, so every response is `no-store` — unlike the public web app, where
 *    caching is the point.
 */

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store, private' },
        ],
      },
    ];
  },
};

export default nextConfig;
