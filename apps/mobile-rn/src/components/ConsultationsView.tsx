import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ChatMessage } from '../chat';
import {
  authHeaders,
  getSnapshot,
  subscribe,
} from '../auth/session';
import {
  BookingError,
  fetchBookings,
  fetchMessages,
  pickLiveBooking,
  sendMessage,
  type BookingSummary,
} from '../bookings';
import { REALTIME_WS_URL } from '../config';
import { ChatPanel } from './ChatPanel';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * Live consultations — item S10, the socket that used to be blocked on mobile
 * sign-in (backlog `B4`).
 *
 * The sequence is the point: no session, no socket. The panel is rendered with
 * `wsUrl`/`token` only once the store says `signed-in`, and the token it passes
 * is the caller's own access token, which the gateway verifies against the
 * backend's JWKS — so there is no second credential and no dev seam in the
 * path. Sign out and the socket goes with it, because the effect tears down on
 * the status change rather than waiting for the token to age out.
 *
 * The booking is chosen by `pickLiveBooking`: a conversation worth opening
 * first, the newest otherwise. Sending goes over REST even when the socket is
 * live — the socket is delivery, the REST call is the write, and a message that
 * only exists in a socket buffer is a message that can be lost.
 */
export function ConsultationsView({ onSignIn }: { onSignIn?: () => void }) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const [active, setActive] = useState<BookingSummary | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signedIn = snapshot.status === 'signed-in';

  useEffect(() => {
    if (!signedIn) {
      setActive(null);
      setMessages([]);
      setToken(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const headers = await authHeaders();
        const authorization = headers['Authorization'] ?? headers['authorization'];
        const bearer =
          typeof authorization === 'string' && authorization.startsWith('Bearer ')
            ? authorization.slice('Bearer '.length)
            : null;

        const bookings = await fetchBookings(headers);
        const chosen = pickLiveBooking(bookings);
        const loaded = chosen === null ? [] : await fetchMessages(chosen.id, headers);
        if (cancelled) return;

        setActive(chosen);
        setRemaining(Math.max(0, bookings.length - (chosen === null ? 0 : 1)));
        setMessages(loaded);
        setToken(bearer);
      } catch (caught) {
        if (cancelled) return;
        setError(
          caught instanceof BookingError && caught.code === 'NETWORK'
            ? strings.errorHint
            : strings.consultations.failed,
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // The access token is a dependency because a rotation changes who the socket
    // authenticates as; the effect re-opens it rather than leaving a stale
    // identity attached to a live connection.
  }, [signedIn, snapshot.session?.accessToken]);

  if (!signedIn) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{strings.consultations.title}</Text>
        <Text style={styles.subtitle}>{strings.consultations.subtitle}</Text>
        <Pressable
          style={styles.cta}
          onPress={() => onSignIn?.()}
          disabled={onSignIn === undefined}
          accessibilityRole="button"
        >
          <Text style={styles.ctaText}>{strings.consultations.signInCta}</Text>
        </Pressable>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={colors.brand600} />
      </View>
    );
  }

  if (error !== null) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{strings.consultations.title}</Text>
        <Text style={styles.error}>{error}</Text>
      </View>
    );
  }

  if (active === null) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{strings.consultations.title}</Text>
        <Text style={styles.subtitle}>{strings.consultations.empty}</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: space.md, marginTop: space.lg }}>
      <Text style={styles.title}>{strings.consultations.title}</Text>
      {remaining > 0 ? (
        <Text style={styles.subtitle}>
          + {remaining} {strings.consultations.otherBookings}
        </Text>
      ) : null}
      <ChatPanel
        conversationId={active.id}
        initialMessages={messages}
        wsUrl={REALTIME_WS_URL.trim().length > 0 ? REALTIME_WS_URL.trim() : null}
        token={token}
        onSend={async (body) => {
          const headers = await authHeaders();
          await sendMessage(active.id, body, headers);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    marginTop: space.lg,
    ...shadow.card,
  },
  title: { fontSize: 17, fontWeight: '700', color: colors.brand950 },
  subtitle: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  error: { fontSize: 13, color: colors.danger700 },
  cta: {
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingVertical: space.md,
    alignItems: 'center',
    ...shadow.raised,
  },
  ctaText: { color: colors.textInverse, fontWeight: '700', fontSize: 14 },
});
