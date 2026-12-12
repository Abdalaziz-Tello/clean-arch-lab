// TODO: import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Keeps the token on the device. Knows storage, nothing about HTTP.
class AuthLocalDataSource {
  // TODO: constructor receiving a FlutterSecureStorage.

  /// TODO: write the token with storage.write(key: ..., value: token).
  Future<void> saveToken(String token) async {
    throw UnimplementedError();
  }

  /// TODO: read it back with storage.read(key: ...), using the same key.
  Future<String?> readToken() async {
    return null;
  }
}
