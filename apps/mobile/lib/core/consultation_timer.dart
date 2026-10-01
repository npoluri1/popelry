/// Domain layer: the client call timer is display-only.
///
/// The server owns billing time. FSD 7.9 is explicit: "Never trust the mobile
/// timer for billing." A client that reports a 3-second consultation when the
/// server observed 300 seconds is a trivial revenue exploit if the client is
/// believed — and the kind of bug an auditor finds, not a test.
///
/// This class exists so the UI can show elapsed time without any code path being
/// able to use it for money. There is deliberately no method that returns a
/// billable amount.
library;

class ConsultationTimer {
  ConsultationTimer({required DateTime startedAtServerOffset})
    : _serverOffset = DateTime.now().difference(startedAtServerOffset);

  /// Difference between device clock and server clock.
  ///
  /// Computed once at call start from the server timestamp. A device with a
  /// skewed clock would otherwise display a wrong elapsed time even though
  /// billing is unaffected.
  final Duration _serverOffset;

  DateTime? _startedAt;
  DateTime? _endedAt;

  void start(DateTime startedAtServer) {
    _startedAt = startedAtServer;
    _endedAt = null;
  }

  void stop(DateTime endedAtServer) {
    _endedAt = endedAtServer;
  }

  /// Display-only. Never used for billing — the server meters independently.
  Duration get displayElapsed {
    final started = _startedAt;
    if (started == null) return Duration.zero;
    final end = _endedAt ?? DateTime.now().subtract(_serverOffset);
    final elapsed = end.difference(started);
    return elapsed.isNegative ? Duration.zero : elapsed;
  }

  String get displayElapsedLabel {
    final d = displayElapsed;
    final hours = d.inHours;
    final minutes = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final seconds = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return hours > 0
        ? '${hours.toString().padLeft(2, '0')}:$minutes:$seconds'
        : '$minutes:$seconds';
  }

  bool get isRunning => _startedAt != null && _endedAt == null;

  /// Duration hint for UI only. The server recomputes this from its own
  /// timestamps; this value is never submitted as authoritative.
  Duration? get advisoryElapsed => displayElapsed;
}
