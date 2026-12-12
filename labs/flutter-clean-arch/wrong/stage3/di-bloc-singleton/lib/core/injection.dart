import 'package:dio/dio.dart';
import 'package:get_it/get_it.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:hader/bloc/auth_bloc.dart';
import 'package:hader/bloc/sessions_bloc.dart';
import 'package:hader/core/dio_client.dart';
import 'package:hader/services/auth_service.dart';
import 'package:hader/services/sessions_service.dart';

final getIt = GetIt.instance;

Future<void> configureDependencies() async {
  final prefs = await SharedPreferences.getInstance();
  getIt.registerSingleton<SharedPreferences>(prefs);
  getIt.registerLazySingleton<Dio>(() => DioClient(getIt()).dio);
  getIt.registerLazySingleton<AuthService>(() => AuthService(getIt(), getIt()));
  getIt.registerLazySingleton<SessionsService>(() => SessionsService(getIt(), getIt()));
  getIt.registerLazySingleton<AuthBloc>(() => AuthBloc(getIt()));
  getIt.registerFactory<SessionsBloc>(() => SessionsBloc(getIt()));
}
