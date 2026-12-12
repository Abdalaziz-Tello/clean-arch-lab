import 'package:dio/dio.dart';

/// One configured Dio for the whole app. In stage 1 the AuthService made its own `Dio()`
/// and repeated the full URL and the Accept header on every call; here they live in one place.
class DioClient {
  static const String baseUrl = 'https://api.hader.test';

  // TODO 1: `final Dio dio = Dio(BaseOptions(baseUrl: baseUrl, connectTimeout: const Duration(seconds: 10)));`
  // TODO 2 (next step): in a constructor, add an InterceptorsWrapper whose onRequest sets
  //         options.headers['Accept'] = 'application/json' and calls handler.next(options).
}
