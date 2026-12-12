import 'package:dio/dio.dart';

class DioClient {
  static const String baseUrl = 'https://api.hader.test';

  final Dio dio = Dio(BaseOptions(
    baseUrl: baseUrl,
    connectTimeout: const Duration(seconds: 10),
    receiveTimeout: const Duration(seconds: 10),
  ));
}
