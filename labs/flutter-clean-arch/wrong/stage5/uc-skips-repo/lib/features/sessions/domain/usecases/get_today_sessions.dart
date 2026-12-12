import 'package:hader/features/sessions/domain/entities/session.dart';
import 'package:hader/features/sessions/domain/repositories/sessions_repository.dart';

class GetTodaySessions {
  GetTodaySessions(this._repository);

  final SessionsRepository _repository;

  Future<List<Session>> call() {
    return Future.value(const <Session>[]);
  }
}
