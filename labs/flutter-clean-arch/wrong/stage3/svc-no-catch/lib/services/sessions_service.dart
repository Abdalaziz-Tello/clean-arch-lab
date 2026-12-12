import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:hader/models/session_model.dart';

class SessionsService {
  SessionsService(this._dio, this._prefs);

  static const String _cacheKey = 'sessions_cache';

  final Dio _dio;
  final SharedPreferences _prefs;

  Future<List<SessionModel>> fetchToday() async {
    final response = await _dio.get('/sessions/today');
    final list = response.data as List<dynamic>;
    await _prefs.setString(_cacheKey, jsonEncode(list));
    return list.map((e) => SessionModel.fromJson(e as Map<String, dynamic>)).toList();
  }
}
