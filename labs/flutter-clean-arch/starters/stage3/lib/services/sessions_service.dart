import 'package:hader/models/session_model.dart';

/// Loads today's sessions. When the network fails it falls back to the last list it saved.
class SessionsService {
  // TODO: constructor receiving Dio and SharedPreferences.

  /// GET /sessions/today. On success save the JSON list under a cache key;
  /// on DioException return the cached list, or rethrow when there is none.
  Future<List<SessionModel>> fetchToday() async {
    throw UnimplementedError();
  }
}
