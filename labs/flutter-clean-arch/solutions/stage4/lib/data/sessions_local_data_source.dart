import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import 'package:hader/models/session_model.dart';

class SessionsLocalDataSource {
  SessionsLocalDataSource(this._prefs);

  static const String _cacheKey = 'sessions_cache';
  static const String _pendingKey = 'pending_check_ins';

  final SharedPreferences _prefs;

  Future<void> cacheSessions(List<SessionModel> sessions) async {
    await _prefs.setString(_cacheKey, jsonEncode(sessions.map((s) => s.toJson()).toList()));
  }

  List<SessionModel>? readCached() {
    final raw = _prefs.getString(_cacheKey);
    if (raw == null) return null;
    final list = jsonDecode(raw) as List<dynamic>;
    return list.map((e) => SessionModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<void> enqueueCheckIn(String sessionId, String checkedAt) async {
    final pending = pendingCheckIns();
    pending.add({'sessionId': sessionId, 'checkedAt': checkedAt});
    await _prefs.setString(_pendingKey, jsonEncode(pending));
  }

  List<Map<String, dynamic>> pendingCheckIns() {
    final raw = _prefs.getString(_pendingKey);
    if (raw == null) return [];
    return (jsonDecode(raw) as List<dynamic>).cast<Map<String, dynamic>>();
  }

  Future<void> clearPending() async {
    await _prefs.remove(_pendingKey);
  }
}
