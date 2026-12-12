import 'package:hader/models/user_model.dart';

// TODO: after `flutter pub add dio`, import it:
// import 'package:dio/dio.dart';

class AuthService {
  static const String baseUrl = 'https://api.hader.test';

  // TODO: give the service its own client: `final Dio _dio = Dio();`

  /// POST {baseUrl}/auth/login with the JSON body {"email": ..., "password": ...}.
  /// Returns the user from the "user" field of the response.
  /// dio throws a DioException on 401 or with no network: turn it into an Exception with a clear message.
  Future<UserModel> login(String email, String password) async {
    // TODO: send the request with _dio.post, read response.data, build the UserModel.
    throw UnimplementedError();
  }
}
