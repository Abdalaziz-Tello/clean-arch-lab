import 'package:dio/dio.dart';

import 'package:hader/data/auth_local_data_source.dart';
import 'package:hader/models/user_model.dart';

class AuthRepository {
  AuthRepository(this._dio, this._local);

  final Dio _dio;
  final AuthLocalDataSource _local;

  Future<UserModel> login(String email, String password) async {
    final response = await _dio.post('/auth/login', data: {'email': email, 'password': password});
    final data = response.data as Map<String, dynamic>;
    await _local.saveToken(data['token'] as String);
    return UserModel.fromJson(data['user'] as Map<String, dynamic>);
  }
}
