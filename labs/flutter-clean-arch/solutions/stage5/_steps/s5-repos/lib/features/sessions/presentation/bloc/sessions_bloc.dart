import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:hader/features/sessions/presentation/bloc/sessions_event.dart';
import 'package:hader/features/sessions/presentation/bloc/sessions_state.dart';
import 'package:hader/features/sessions/domain/repositories/sessions_repository.dart';

class SessionsBloc extends Bloc<SessionsEvent, SessionsState> {
  SessionsBloc(this._repository) : super(const SessionsInitial()) {
    on<LoadSessions>(_onLoad);
    on<CheckInPressed>(_onCheckIn);
    on<SyncPendingRequested>(_onSync);
  }

  final SessionsRepository _repository;

  Future<void> _onLoad(LoadSessions event, Emitter<SessionsState> emit) async {
    emit(const SessionsLoading());
    try {
      final sessions = await _repository.getToday();
      emit(SessionsLoaded(sessions));
    } catch (e) {
      emit(SessionsError(e.toString()));
    }
  }

  Future<void> _onCheckIn(CheckInPressed event, Emitter<SessionsState> emit) async {
    try {
      final sent = await _repository.checkIn(event.sessionId);
      if (sent) {
        emit(CheckInSuccess(event.sessionId));
      } else {
        emit(CheckInQueued(event.sessionId));
      }
    } catch (e) {
      emit(SessionsError(e.toString()));
    }
  }

  Future<void> _onSync(SyncPendingRequested event, Emitter<SessionsState> emit) async {
    try {
      final count = await _repository.syncPending();
      emit(SyncCompleted(count));
    } catch (e) {
      emit(SessionsError(e.toString()));
    }
  }
}
