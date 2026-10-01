import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ChatSocket, type ChatMessage, type ChatStatus } from '../chat';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * The conversation surface — Stage 6, item B4.
 *
 * Presentational over the transport in `../chat`: the socket, ordering and replay
 * live there and are unit-tested; this renders the transcript and owns the draft.
 *
 * The socket is optional. `wsUrl`/`token` are props rather than read from config
 * because the mobile app has no session yet — sign-in is Stage 1 on the backend
 * and the client half has not shipped — and a component that invented its own
 * credential would be a second auth scheme. When they are `null` the panel renders
 * the transcript and the compose box and says live updates are off; when a session
 * exists the host passes them and the socket connects.
 *
 * `onSend` is supplied by the host because persistence is a REST call the host
 * already knows how to authenticate. The panel never posts anything itself.
 */
export function ChatPanel({
  conversationId,
  initialMessages,
  wsUrl,
  token,
  onSend,
}: {
  conversationId: string;
  initialMessages: readonly ChatMessage[];
  wsUrl: string | null;
  token: string | null;
  onSend?: (body: string) => Promise<void>;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([...initialMessages]);
  const [status, setStatus] = useState<ChatStatus>('idle');
  const [online, setOnline] = useState<string[]>([]);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<ChatSocket | null>(null);

  useEffect(() => {
    if (wsUrl === null || token === null) return;
    const socket = new ChatSocket({
      url: `${wsUrl}?token=${encodeURIComponent(token)}`,
      token,
      conversationId,
      onChange: (next) => setMessages([...next]),
      onStatus: setStatus,
      onPresence: setOnline,
      onTyping: (_userId, isTyping) => setTyping(isTyping),
    });
    socketRef.current = socket;
    socket.connect();
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [conversationId, token, wsUrl]);

  const live = wsUrl !== null && token !== null;
  const ordered = useMemo(() => [...messages].sort((a, b) => a.seq - b.seq), [messages]);

  async function submit(): Promise<void> {
    const body = draft.trim();
    if (body.length === 0) return;
    setError(null);
    setDraft('');
    try {
      // The socket echoes the stored message; the host persists over REST.
      socketRef.current?.send(body);
      await onSend?.(body);
    } catch {
      setError(strings.chatPanel.sendFailed);
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>{strings.chatPanel.title}</Text>

      <Text style={styles.status} accessibilityRole="text">
        {!live
          ? strings.chatPanel.offline
          : status === 'open'
            ? online.length > 0
              ? `${strings.chatPanel.live} · ${online.length} ${strings.chatPanel.online}`
              : strings.chatPanel.live
            : strings.chatPanel.connecting}
        {typing ? ` · ${strings.chatPanel.typing}` : ''}
      </Text>

      {error !== null ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.messages}>
        {ordered.length === 0 ? <Text style={styles.empty}>{strings.chatPanel.empty}</Text> : null}
        {ordered.map((message) => (
          <View key={message.id} style={styles.message}>
            <Text style={styles.sender}>{message.senderId.slice(0, 8)}</Text>
            <Text style={styles.body}>{message.body}</Text>
          </View>
        ))}
      </View>

      <View style={styles.compose}>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={(value) => {
            setDraft(value);
            socketRef.current?.setTyping(value.length > 0);
          }}
          placeholder={strings.chatPanel.placeholder}
          placeholderTextColor={colors.textMuted}
          multiline
          maxLength={4000}
        />
        <Pressable
          style={[styles.send, draft.trim().length === 0 ? styles.sendDisabled : null]}
          onPress={submit}
          disabled={draft.trim().length === 0}
          accessibilityRole="button"
        >
          <Text style={styles.sendText}>{strings.chatPanel.send}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    ...shadow.card,
  },
  heading: { fontSize: 19, fontWeight: '700', color: colors.brand950 },
  status: { fontSize: 11, color: colors.textMuted },
  error: { color: colors.danger700, fontSize: 12 },
  messages: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.sm,
    minHeight: 120,
    backgroundColor: colors.surfaceSubtle,
  },
  empty: { color: colors.textMuted, fontSize: 12 },
  message: { gap: 2 },
  sender: { fontSize: 10, color: colors.textMuted, textTransform: 'uppercase' },
  body: { color: colors.text, fontSize: 14 },
  compose: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' },
  input: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.lg,
    padding: space.md,
    minHeight: 44,
    color: colors.text,
    fontSize: 15,
  },
  send: {
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    ...shadow.raised,
  },
  sendDisabled: { backgroundColor: colors.brand300, shadowOpacity: 0 },
  sendText: { color: colors.textInverse, fontWeight: '700', fontSize: 14 },
});
