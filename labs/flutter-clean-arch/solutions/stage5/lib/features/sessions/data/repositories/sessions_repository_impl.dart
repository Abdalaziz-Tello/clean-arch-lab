import 'package:dio/dio.dart';

import 'package:hader/features/sessions/data/datasources/sessions_local_data_source.dart';
import 'package:hader/features/sessions/data/datasources/sessions_remote_data_source.dart';
import 'package:hader/features/sessions/domain/entities/session.dart';
import 'package:hader/features/sessions/domain/repositories/sessions_repository.dart';

class SessionsRepositoryImpl implements SessionsRepository {
  SessionsRepositoryImpl(this._remote, this._local);

  final SessionsRemoteDataSource _remote;
  final SessionsLocalDataSource _local;

  @override
  Future<List<Session>> getToday() async {
    try {
      final models = await _remote.fetchToday();
      await _local.cacheSessions(models);
      return models.map((m) => m.toEntity()).toList();
    } on DioException {
      final cached = _local.readCached();
      if (cached == null) rethrow;
      return cached.map((m) => m.toEntity()).toList();
    }
  }

  @override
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

  @override
  Future<int> syncPending() async {
    final pending = _local.pendingCheckIns();
    for (final p in pending) {
      await _remote.checkIn(p['sessionId'] as String, p['checkedAt'] as String);
    }
    await _local.clearPending();
    return pending.length;
  }
}
