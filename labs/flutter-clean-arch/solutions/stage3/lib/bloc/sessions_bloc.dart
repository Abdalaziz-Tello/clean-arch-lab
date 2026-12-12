import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:hader/bloc/sessions_event.dart';
import 'package:hader/bloc/sessions_state.dart';
import 'package:hader/services/sessions_service.dart';

class SessionsBloc extends Bloc<SessionsEvent, SessionsState> {
  SessionsBloc(this._service) : super(const SessionsInitial()) {
    on<LoadSessions>(_onLoad);
  }

  final SessionsService _service;

  Future<void> _onLoad(LoadSessions event, Emitter<SessionsState> emit) async {
    emit(const SessionsLoading());
    try {
      final sessions = await _service.fetchToday();
      emit(SessionsLoaded(sessions));
    } catch (e) {
      emit(SessionsError(e.toString()));
    }
  }
}
