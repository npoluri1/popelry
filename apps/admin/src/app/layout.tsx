import type { Metadata } from 'next';
import Link from 'next/link';

import { SessionNav } from '@/components/session-nav';

/**
 * Admin root layout.
 *
 * `robots: noindex` in metadata as well as the `X-Robots-Tag` header from
 * next.config. Two mechanisms, deliberately: the header covers crawlers that
 * never render the page, and the meta tag covers the ones that do. Either alone
 * leaves a gap.
 */
export const metadata: Metadata = {
  title: 'popelry operations',
  // No marketing copy here. An internal tool should not be summarisable.
  description: 'Internal operations console',
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav className="nav">
          <Link href="/">Operations</Link>
          <Link href="/support">Support</Link>
          {/* Session state comes from the server: the token is in an httpOnly
              cookie this component cannot read, so the only honest source for
              "signed in as whom" is an endpoint that can. */}
          <span className="nav__end">
            <SessionNav />
          </span>
        </nav>
        {children}
      </body>
    </html>
  );
}
