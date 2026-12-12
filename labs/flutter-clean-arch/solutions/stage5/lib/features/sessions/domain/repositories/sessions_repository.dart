import 'package:hader/features/sessions/domain/entities/session.dart';

abstract class SessionsRepository {
  Future<List<Session>> getToday();

  Future<bool> checkIn(String sessionId);

  Future<int> syncPending();
}
