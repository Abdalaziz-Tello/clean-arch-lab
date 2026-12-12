import 'package:dio/dio.dart';

import 'package:hader/models/session_model.dart';

class SessionsRemoteDataSource {
  SessionsRemoteDataSource(this._dio);

  final Dio _dio;

  Future<List<SessionModel>> fetchToday() async {
    final response = await _dio.get('/sessions/today');
    final list = response.data as List<dynamic>;
    return list.map((e) => SessionModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<void> checkIn(String sessionId, String checkedAt) async {
    await _dio.post('/sessions/$sessionId/check-in', data: {'checkedAt': checkedAt});
  }
}
