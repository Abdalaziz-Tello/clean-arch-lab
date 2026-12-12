import 'package:dio/dio.dart';

import 'package:hader/features/auth/data/datasources/auth_local_data_source.dart';

/// Given in this stage: the interceptor now asks the AuthLocalDataSource for the token
/// instead of reading SharedPreferences itself.
class DioClient {
  DioClient(this._authLocal) {
    dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) async {
      options.headers['Accept'] = 'application/json';
      final token = await _authLocal.readToken();
      if (token != null) {
        options.headers['Authorization'] = 'Bearer $token';
      }
      handler.next(options);
    }));
  }

  static const String baseUrl = 'https://api.hader.test';

  final AuthLocalDataSource _authLocal;

  final Dio dio = Dio(BaseOptions(
    baseUrl: baseUrl,
    connectTimeout: const Duration(seconds: 10),
    receiveTimeout: const Duration(seconds: 10),
  ));
}
