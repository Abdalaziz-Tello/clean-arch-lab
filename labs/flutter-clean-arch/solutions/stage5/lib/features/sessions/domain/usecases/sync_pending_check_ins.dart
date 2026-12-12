import 'package:hader/features/sessions/domain/repositories/sessions_repository.dart';

class SyncPendingCheckIns {
  SyncPendingCheckIns(this._repository);

  final SessionsRepository _repository;

  Future<int> call() {
    return _repository.syncPending();
  }
}
