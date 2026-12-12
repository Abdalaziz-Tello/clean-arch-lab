import 'package:hader/features/auth/domain/entities/user.dart';
import 'package:hader/features/auth/data/repositories/auth_repository_impl.dart';

class Login {
  Login(this._repository);

  final AuthRepositoryImpl _repository;

  Future<User> call(String email, String password) {
    return _repository.login(email, password);
  }
}
