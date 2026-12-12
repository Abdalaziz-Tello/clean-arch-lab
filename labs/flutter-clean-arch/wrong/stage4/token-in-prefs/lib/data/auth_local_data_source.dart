import 'package:shared_preferences/shared_preferences.dart';

class AuthLocalDataSource {
  AuthLocalDataSource(this._storage);

  static const String _tokenKey = 'token';

  final SharedPreferences _storage;

  Future<void> saveToken(String token) async {
    await _storage.setString(_tokenKey, token);
  }

  Future<String?> readToken() async {
    return _storage.getString(_tokenKey);
  }
}
