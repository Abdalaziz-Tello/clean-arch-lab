import 'package:hader/services/sessions_service.dart';

// TODO: `extends Bloc<SessionsEvent, SessionsState>`, start in SessionsInitial,
// and on LoadSessions emit SessionsLoading, then SessionsLoaded or SessionsError.
class SessionsBloc {
  SessionsBloc(this._service);

  final SessionsService _service;
}
