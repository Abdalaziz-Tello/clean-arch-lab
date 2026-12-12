import 'package:dio/dio.dart';
import 'package:shared_preferences/shared_preferences.dart';

class DioClient {
  DioClient(this._prefs) {
    dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) {
      options.headers['Accept'] = 'application/json';
      final token = _prefs.getString('auth_token');
      if (token != null) {
        options.headers['Authorization'] = 'Bearer $token';
      }
      handler.next(options);
    }));
  }

  static const String baseUrl = 'https://api.hader.test';

  final SharedPreferences _prefs;

  final Dio dio = Dio(BaseOptions(
    baseUrl: baseUrl,
    connectTimeout: const Duration(seconds: 10),
    receiveTimeout: const Duration(seconds: 10),
  ));
}
