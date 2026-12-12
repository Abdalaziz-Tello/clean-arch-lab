import 'package:dio/dio.dart';

import 'package:hader/models/session_model.dart';

/// Sessions API: GET /sessions/today and POST /sessions/{id}/check-in.
class SessionsRemoteDataSource {
  SessionsRemoteDataSource(this._dio);

  final Dio _dio;

  Future<List<SessionModel>> fetchToday() async {
    // TODO: GET /sessions/today and map the list to SessionModel (no caching here).
    throw UnimplementedError();
  }

  /// POST /sessions/{sessionId}/check-in with body {"checkedAt": checkedAt}.
  Future<void> checkIn(String sessionId, String checkedAt) async {
    // TODO
    throw UnimplementedError();
  }
}
