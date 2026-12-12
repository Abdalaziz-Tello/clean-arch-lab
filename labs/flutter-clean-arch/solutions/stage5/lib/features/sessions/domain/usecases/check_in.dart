import 'package:hader/features/sessions/domain/repositories/sessions_repository.dart';

class CheckIn {
  CheckIn(this._repository);

  final SessionsRepository _repository;

  Future<bool> call(String sessionId) {
    return _repository.checkIn(sessionId);
  }
}
