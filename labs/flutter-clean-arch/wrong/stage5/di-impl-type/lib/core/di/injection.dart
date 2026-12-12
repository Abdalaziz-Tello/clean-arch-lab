import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:get_it/get_it.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:hader/core/network/dio_client.dart';
import 'package:hader/features/auth/data/datasources/auth_local_data_source.dart';
import 'package:hader/features/auth/data/datasources/auth_remote_data_source.dart';
import 'package:hader/features/auth/data/repositories/auth_repository_impl.dart';
import 'package:hader/features/auth/domain/repositories/auth_repository.dart';
import 'package:hader/features/auth/domain/usecases/login.dart';
import 'package:hader/features/auth/presentation/bloc/auth_bloc.dart';
import 'package:hader/features/sessions/data/datasources/sessions_local_data_source.dart';
import 'package:hader/features/sessions/data/datasources/sessions_remote_data_source.dart';
import 'package:hader/features/sessions/data/repositories/sessions_repository_impl.dart';
import 'package:hader/features/sessions/domain/repositories/sessions_repository.dart';
import 'package:hader/features/sessions/domain/usecases/check_in.dart';
import 'package:hader/features/sessions/domain/usecases/get_today_sessions.dart';
import 'package:hader/features/sessions/domain/usecases/sync_pending_check_ins.dart';
import 'package:hader/features/sessions/presentation/bloc/sessions_bloc.dart';

final getIt = GetIt.instance;

Future<void> configureDependencies() async {
  // external
  final prefs = await SharedPreferences.getInstance();
  getIt.registerSingleton<SharedPreferences>(prefs);
  getIt.registerLazySingleton<FlutterSecureStorage>(() => const FlutterSecureStorage());

  // data
  getIt.registerLazySingleton<AuthLocalDataSource>(() => AuthLocalDataSource(getIt()));
  getIt.registerLazySingleton<Dio>(() => DioClient(getIt()).dio);
  getIt.registerLazySingleton<AuthRemoteDataSource>(() => AuthRemoteDataSource(getIt()));
  getIt.registerLazySingleton<SessionsRemoteDataSource>(() => SessionsRemoteDataSource(getIt()));
  getIt.registerLazySingleton<SessionsLocalDataSource>(() => SessionsLocalDataSource(getIt()));

  // repositories: registered under the domain type, built from the data implementation
  getIt.registerLazySingleton<AuthRepositoryImpl>(() => AuthRepositoryImpl(getIt(), getIt()));
  getIt.registerLazySingleton<SessionsRepository>(() => SessionsRepositoryImpl(getIt(), getIt()));

  // use cases
  getIt.registerLazySingleton<Login>(() => Login(getIt()));
  getIt.registerLazySingleton<GetTodaySessions>(() => GetTodaySessions(getIt()));
  getIt.registerLazySingleton<CheckIn>(() => CheckIn(getIt()));
  getIt.registerLazySingleton<SyncPendingCheckIns>(() => SyncPendingCheckIns(getIt()));

  // presentation
  getIt.registerFactory<AuthBloc>(() => AuthBloc(getIt()));
  getIt.registerFactory<SessionsBloc>(() => SessionsBloc(getIt(), getIt(), getIt()));
}
