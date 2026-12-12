import 'package:hader/features/sessions/domain/entities/session.dart';

sealed class SessionsState {
  const SessionsState();
}

final class SessionsInitial extends SessionsState {
  const SessionsInitial();
}

final class SessionsLoading extends SessionsState {
  const SessionsLoading();
}

final class SessionsLoaded extends SessionsState {
  const SessionsLoaded(this.sessions);

  final List<Session> sessions;
}

final class SessionsError extends SessionsState {
  const SessionsError(this.message);

  final String message;
}

/// The server accepted the check-in.
final class CheckInSuccess extends SessionsState {
  const CheckInSuccess(this.sessionId);

  final String sessionId;
}

/// No network: the check-in waits in the local queue until syncPending().
final class CheckInQueued extends SessionsState {
  const CheckInQueued(this.sessionId);

  final String sessionId;
}

final class SyncCompleted extends SessionsState {
  const SyncCompleted(this.count);

  final int count;
}
