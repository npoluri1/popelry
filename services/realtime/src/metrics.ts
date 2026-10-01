/**
 * Gateway observability — Stage 6, item B5.
 *
 * The socket path had no instrumentation, so "delivery is slow" or "replay is
 * failing" was unfalsifiable: nothing recorded how long a send took, how often a
 * resume happened, or how many messages a resume carried. These counters are the
 * minimum needed to answer those questions from the running gateway, exposed at
 * `GET /metrics` as JSON.
 *
 * Deliberately in-process and lock-free: the gateway is a single process, the
 * numbers are monotonically increasing, and a metrics call must never be able to
 * fail or block a delivery. A real deployment scrapes this endpoint into
 * Prometheus/CloudWatch; the shape here is chosen so that wiring is a mapping,
 * not a rewrite.
 */
export interface MetricsSnapshot {
  messages_delivered: number;
  deliveries_replayed: number;
  messages_replayed: number;
  typing_throttled: number;
  delivery_latency_ms: {
    count: number;
    sum: number;
    max: number;
  };
}

export interface GatewayMetrics {
  /** A message was persisted and fanned out; `latencyMs` is socket-arrival to fan-out. */
  messageDelivered(latencyMs: number): void;
  /** A `resume` was served; `count` is how many messages it replayed. */
  replayServed(count: number): void;
  /** A typing frame was dropped by the throttle. */
  typingThrottled(): void;
  snapshot(): MetricsSnapshot;
}

export class InMemoryMetrics implements GatewayMetrics {
  private messagesDelivered = 0;
  private deliveriesReplayed = 0;
  private messagesReplayed = 0;
  private typingThrottledCount = 0;
  private latencyCount = 0;
  private latencySum = 0;
  private latencyMax = 0;

  messageDelivered(latencyMs: number): void {
    this.messagesDelivered += 1;
    this.latencyCount += 1;
    this.latencySum += latencyMs;
    if (latencyMs > this.latencyMax) this.latencyMax = latencyMs;
  }

  replayServed(count: number): void {
    this.deliveriesReplayed += 1;
    this.messagesReplayed += count;
  }

  typingThrottled(): void {
    this.typingThrottledCount += 1;
  }

  snapshot(): MetricsSnapshot {
    return {
      messages_delivered: this.messagesDelivered,
      deliveries_replayed: this.deliveriesReplayed,
      messages_replayed: this.messagesReplayed,
      typing_throttled: this.typingThrottledCount,
      delivery_latency_ms: {
        count: this.latencyCount,
        sum: this.latencySum,
        max: this.latencyMax,
      },
    };
  }
}
