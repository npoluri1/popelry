import type { Metadata } from 'next';
import Link from 'next/link';
import { setRequestLocale } from 'next-intl/server';

import { ChatConversation } from '@/components/chat-conversation';
import { asLocale, type Locale } from '@/i18n/routing';
import { bookingSessionEnabled, listMessages, realtimeSocketUrl } from '@/lib/booking-api';
import type { ChatMessage } from '@/lib/chat';

/**
 * A booking's conversation — Stage 6, item B4.
 *
 * Server-rendered on purpose: the transcript is the durable read, so the page
 * arrives with the history already in it and the socket then takes over. A
 * client-only chat screen renders an empty thread until the first fetch resolves,
 * which is the moment a reconnecting customer is most likely to think their
 * messages were lost.
 *
 * Noindex, like the rest of the per-customer pages: the same URL is a different
 * conversation for every requester.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale; bookingId: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: `Conversation — popelry`,
    robots: { index: false, follow: false },
    other: { 'x-locale': locale },
  };
}

export default async function ChatPage({
  params,
}: {
  params: Promise<{ locale: Locale; bookingId: string }>;
}) {
  const { locale, bookingId } = await params;
  setRequestLocale(locale);

  const enabled = await bookingSessionEnabled();
  let messages: ChatMessage[] = [];
  let failed = false;
  if (enabled) {
    try {
      messages = await listMessages(bookingId);
    } catch {
      failed = true;
    }
  }

  return (
    <main className="page container">
      <p>
        <Link href={`/${asLocale(locale)}/bookings`}>← Bookings</Link>
      </p>
      <h1>Conversation</h1>
      <p className="lede muted">Booking {bookingId.slice(0, 8)}</p>

      {!enabled ? (
        <div className="empty-state">
          <p>Chat is available when local booking is enabled.</p>
        </div>
      ) : failed ? (
        <p className="booking-panel__error" role="alert">
          The conversation could not be loaded. It may not exist for this booking yet.
        </p>
      ) : (
        <ChatConversation
          bookingId={bookingId}
          initialMessages={messages}
          socketUrl={realtimeSocketUrl()}
        />
      )}
    </main>
  );
}
