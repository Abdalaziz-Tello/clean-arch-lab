import 'package:hader/features/auth/domain/entities/user.dart';
import 'package:hader/features/auth/domain/repositories/auth_repository.dart';

class Login {
  Login(this._repository);

  final AuthRepository _repository;

  Future<User> call(String email, String password) {
    return _repository.login(email, password);
  }
}
