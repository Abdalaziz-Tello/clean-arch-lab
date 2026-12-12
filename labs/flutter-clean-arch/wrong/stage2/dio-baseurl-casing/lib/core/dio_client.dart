import 'package:dio/dio.dart';

class DioClient {
  DioClient() {
    dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) {
      options.headers['Accept'] = 'application/json';
      handler.next(options);
    }));
  }

  static const String baseUrl = 'https://api.hader.test';

  final Dio dio = Dio(BaseOptions(
    baseURL: baseUrl,
    connectTimeout: const Duration(seconds: 10),
    receiveTimeout: const Duration(seconds: 10),
  ));
}
