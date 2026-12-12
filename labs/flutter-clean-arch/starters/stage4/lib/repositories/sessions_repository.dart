import 'package:hader/data/sessions_local_data_source.dart';
import 'package:hader/data/sessions_remote_data_source.dart';
import 'package:hader/models/session_model.dart';

/// Decides where data comes from: network first, device storage when offline.
class SessionsRepository {
  // TODO: constructor receiving SessionsRemoteDataSource and SessionsLocalDataSource.

  /// TODO: the cache logic that lived in SessionsService (see "before").
  Future<List<SessionModel>> getToday() async {
    throw UnimplementedError();
  }

  /// TODO: send the check-in; on a connection error queue it locally.
  /// Returns true when the server accepted it, false when it was queued.
  Future<bool> checkIn(String sessionId) async {
    throw UnimplementedError();
  }

  /// TODO: send every queued check-in, then clear the queue. Returns how many were sent.
  Future<int> syncPending() async {
    throw UnimplementedError();
  }
}
