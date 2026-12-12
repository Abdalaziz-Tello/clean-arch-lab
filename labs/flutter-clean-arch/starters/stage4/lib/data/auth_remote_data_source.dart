import 'package:dio/dio.dart';

import 'package:hader/models/user_model.dart';

/// Talks to the auth API. Knows paths and JSON, nothing about storage.
class AuthRemoteDataSource {
  AuthRemoteDataSource(this._dio);

  final Dio _dio;

  /// POST /auth/login. Returns the token and the user.
  Future<({String token, UserModel user})> login(String email, String password) async {
    // TODO: move the request from AuthService.login here (without the setString).
    throw UnimplementedError();
  }
}
