import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:hader/models/user_model.dart';

class AuthService {
  AuthService(this._dio);

  final Dio _dio;

  Future<UserModel> login(String email, String password) async {
    final response = await _dio.post('/auth/login', data: {'email': email, 'password': password});
    final data = jsonDecode(response.data) as Map<String, dynamic>;
    return UserModel.fromJson(data['user'] as Map<String, dynamic>);
  }
}
