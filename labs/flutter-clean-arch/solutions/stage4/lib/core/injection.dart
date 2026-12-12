import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:get_it/get_it.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:hader/bloc/auth_bloc.dart';
import 'package:hader/bloc/sessions_bloc.dart';
import 'package:hader/core/dio_client.dart';
import 'package:hader/data/auth_local_data_source.dart';
import 'package:hader/data/auth_remote_data_source.dart';
import 'package:hader/data/sessions_local_data_source.dart';
import 'package:hader/data/sessions_remote_data_source.dart';
import 'package:hader/repositories/auth_repository.dart';
import 'package:hader/repositories/sessions_repository.dart';

final getIt = GetIt.instance;

Future<void> configureDependencies() async {
  final prefs = await SharedPreferences.getInstance();
  getIt.registerSingleton<SharedPreferences>(prefs);
  getIt.registerLazySingleton<FlutterSecureStorage>(() => const FlutterSecureStorage());

  getIt.registerLazySingleton<AuthLocalDataSource>(() => AuthLocalDataSource(getIt()));
  getIt.registerLazySingleton<Dio>(() => DioClient(getIt()).dio);
  getIt.registerLazySingleton<AuthRemoteDataSource>(() => AuthRemoteDataSource(getIt()));
  getIt.registerLazySingleton<AuthRepository>(() => AuthRepository(getIt(), getIt()));

  getIt.registerLazySingleton<SessionsRemoteDataSource>(() => SessionsRemoteDataSource(getIt()));
  getIt.registerLazySingleton<SessionsLocalDataSource>(() => SessionsLocalDataSource(getIt()));
  getIt.registerLazySingleton<SessionsRepository>(() => SessionsRepository(getIt(), getIt()));

  getIt.registerFactory<AuthBloc>(() => AuthBloc(getIt()));
  getIt.registerFactory<SessionsBloc>(() => SessionsBloc(getIt()));
}
