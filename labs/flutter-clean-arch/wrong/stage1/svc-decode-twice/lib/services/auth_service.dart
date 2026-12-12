import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:hader/models/user_model.dart';

class AuthService {
  static const String baseUrl = 'https://api.hader.test';

  final Dio _dio = Dio();

  Future<UserModel> login(String email, String password) async {
    try {
      final response = await _dio.post(
        '$baseUrl/auth/login',
        data: {'email': email, 'password': password},
        options: Options(headers: {'Accept': 'application/json'}),
      );
      final data = jsonDecode(response.data) as Map<String, dynamic>;
      return UserModel.fromJson(data['user'] as Map<String, dynamic>);
    } on DioException catch (e) {
      throw Exception('Login failed (${e.response?.statusCode})');
    }
  }
}
