import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:hader/features/sessions/domain/usecases/check_in.dart';
import 'package:hader/features/sessions/domain/usecases/get_today_sessions.dart';
import 'package:hader/features/sessions/domain/usecases/sync_pending_check_ins.dart';
import 'package:hader/features/sessions/presentation/bloc/sessions_event.dart';
import 'package:hader/features/sessions/presentation/bloc/sessions_state.dart';

class SessionsBloc extends Bloc<SessionsEvent, SessionsState> {
  SessionsBloc(this._getToday, this._checkIn, this._syncPending) : super(const SessionsInitial()) {
    on<LoadSessions>(_onLoad);
    on<CheckInPressed>(_onCheckIn);
    on<SyncPendingRequested>(_onSync);
  }

  final GetTodaySessions _getToday;
  final CheckIn _checkIn;
  final SyncPendingCheckIns _syncPending;

  Future<void> _onLoad(LoadSessions event, Emitter<SessionsState> emit) async {
    emit(const SessionsLoading());
    try {
      final sessions = await _getToday();
      emit(SessionsLoaded(sessions));
    } catch (e) {
      emit(SessionsError(e.toString()));
    }
  }

  Future<void> _onCheckIn(CheckInPressed event, Emitter<SessionsState> emit) async {
    try {
      final sent = await _checkIn(event.sessionId);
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
      final count = await _syncPending();
      emit(SyncCompleted(count));
    } catch (e) {
      emit(SessionsError(e.toString()));
    }
  }
}
