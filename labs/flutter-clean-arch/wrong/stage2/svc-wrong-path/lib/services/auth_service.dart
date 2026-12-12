import 'package:dio/dio.dart';
import 'package:hader/models/user_model.dart';

class AuthService {
  AuthService(this._dio);

  final Dio _dio;

  Future<UserModel> login(String email, String password) async {
    final response = await _dio.post('/auth/signin', data: {'email': email, 'password': password});
    final data = response.data as Map<String, dynamic>;
    return UserModel.fromJson(data['user'] as Map<String, dynamic>);
  }
}
