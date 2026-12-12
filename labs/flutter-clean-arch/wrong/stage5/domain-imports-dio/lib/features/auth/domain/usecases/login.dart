import 'package:dio/dio.dart';
import 'package:hader/features/auth/domain/entities/user.dart';
import 'package:hader/features/auth/domain/repositories/auth_repository.dart';

class Login {
  Login(this._repository);

  final AuthRepository _repository;

  Future<User> call(String email, String password) async {
    try {
      return await _repository.login(email, password);
    } on DioException {
      rethrow;
    }
  }
}
