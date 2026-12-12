import 'package:shared_preferences/shared_preferences.dart';

import 'package:hader/models/session_model.dart';

/// Device storage for sessions: the offline cache and the queue of pending check-ins.
class SessionsLocalDataSource {
  SessionsLocalDataSource(this._prefs);

  final SharedPreferences _prefs;

  /// TODO: save the list as JSON under a cache key.
  Future<void> cacheSessions(List<SessionModel> sessions) async {
    throw UnimplementedError();
  }

  /// TODO: read the cache back (same key); null when nothing was cached.
  List<SessionModel>? readCached() {
    return null;
  }

  /// TODO: append {"sessionId", "checkedAt"} to the JSON list stored under a queue key.
  Future<void> enqueueCheckIn(String sessionId, String checkedAt) async {
    throw UnimplementedError();
  }

  /// TODO: the queued check-ins (same queue key), empty when there are none.
  List<Map<String, dynamic>> pendingCheckIns() {
    return [];
  }

  /// TODO: remove the queue key.
  Future<void> clearPending() async {
    throw UnimplementedError();
  }
}
