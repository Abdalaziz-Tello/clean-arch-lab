sealed class SessionsEvent {
  const SessionsEvent();
}

final class LoadSessions extends SessionsEvent {
  const LoadSessions();
}

final class CheckInPressed extends SessionsEvent {
  const CheckInPressed(this.sessionId);

  final String sessionId;
}

final class SyncPendingRequested extends SessionsEvent {
  const SyncPendingRequested();
}
