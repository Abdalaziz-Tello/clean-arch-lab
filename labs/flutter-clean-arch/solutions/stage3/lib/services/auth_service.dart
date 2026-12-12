import 'package:dio/dio.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:hader/models/user_model.dart';

class AuthService {
  AuthService(this._dio, this._prefs);

  final Dio _dio;
  final SharedPreferences _prefs;

  Future<UserModel> login(String email, String password) async {
    final response = await _dio.post('/auth/login', data: {'email': email, 'password': password});
    final data = response.data as Map<String, dynamic>;
    await _prefs.setString('token', data['token'] as String);
    return UserModel.fromJson(data['user'] as Map<String, dynamic>);
  }
}
