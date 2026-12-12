import 'package:dio/dio.dart';

import 'package:hader/data/sessions_local_data_source.dart';
import 'package:hader/data/sessions_remote_data_source.dart';
import 'package:hader/models/session_model.dart';

class SessionsRepository {
  SessionsRepository(this._remote, this._local);

  final SessionsRemoteDataSource _remote;
  final SessionsLocalDataSource _local;

  Future<List<SessionModel>> getToday() async {
    try {
      final sessions = await _remote.fetchToday();
      await _local.cacheSessions(sessions);
      return sessions;
    } on DioException {
      final cached = _local.readCached();
      if (cached == null) rethrow;
      return cached;
    }
  }

  Future<bool> checkIn(String sessionId) async {
    final checkedAt = DateTime.now().toUtc().toIso8601String();
    try {
      await _remote.checkIn(sessionId, checkedAt);
      return true;
    } on DioException catch (e) {
      if (e.type != DioExceptionType.connectionError && e.type != DioExceptionType.connectionTimeout) rethrow;
      await _local.enqueueCheckIn(sessionId, checkedAt);
      return false;
    }
  }

  Future<int> syncPending() async {
    final pending = _local.pendingCheckIns();
    for (final p in pending) {
      await _remote.checkIn(p['sessionId'] as String, p['checkedAt'] as String);
    }
    await _local.clearPending();
    return pending.length;
  }
}
