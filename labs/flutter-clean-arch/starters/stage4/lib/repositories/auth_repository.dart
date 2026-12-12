import 'package:hader/data/auth_local_data_source.dart';
import 'package:hader/data/auth_remote_data_source.dart';
import 'package:hader/models/user_model.dart';

/// The single entry point for auth: the bloc talks to this, never to the data sources.
class AuthRepository {
  // TODO: constructor receiving AuthRemoteDataSource and AuthLocalDataSource.

  /// TODO: call remote.login, save the token through the local source, return the user.
  Future<UserModel> login(String email, String password) async {
    throw UnimplementedError();
  }
}
