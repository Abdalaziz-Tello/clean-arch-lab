import 'package:hader/features/auth/data/datasources/auth_local_data_source.dart';
import 'package:hader/features/auth/data/datasources/auth_remote_data_source.dart';
import 'package:hader/features/auth/domain/entities/user.dart';
import 'package:hader/features/auth/domain/repositories/auth_repository.dart';

class AuthRepositoryImpl implements AuthRepository {
  AuthRepositoryImpl(this._remote, this._local);

  final AuthRemoteDataSource _remote;
  final AuthLocalDataSource _local;

  @override
  Future<User> login(String email, String password) async {
    final result = await _remote.login(email, password);
    await _local.saveToken(result.token);
    return result.user.toEntity();
  }
}
