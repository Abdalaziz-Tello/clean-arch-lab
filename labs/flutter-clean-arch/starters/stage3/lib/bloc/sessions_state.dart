import 'package:hader/models/session_model.dart';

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

  final List<SessionModel> sessions;
}

final class SessionsError extends SessionsState {
  const SessionsError(this.message);

  final String message;
}
