import 'package:hader/data/auth_local_data_source.dart';
import 'package:hader/data/auth_remote_data_source.dart';
import 'package:hader/models/user_model.dart';

class AuthRepository {
  AuthRepository(this._remote, this._local);

  final AuthRemoteDataSource _remote;
  final AuthLocalDataSource _local;

  Future<UserModel> login(String email, String password) async {
    final result = await _remote.login(email, password);
    await _local.saveToken(result.token);
    return result.user;
  }
}
