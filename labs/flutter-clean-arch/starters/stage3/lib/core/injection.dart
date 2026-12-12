import 'package:get_it/get_it.dart';

/// The app's service locator. main.dart awaits configureDependencies() before runApp.
final getIt = GetIt.instance;

Future<void> configureDependencies() async {
  // TODO 1: final prefs = await SharedPreferences.getInstance(); register it as a singleton.
  // TODO 2: register Dio (from DioClient), AuthService and SessionsService as lazy singletons.
  // TODO 3: register AuthBloc and SessionsBloc as factories (a fresh bloc per BlocProvider).
}
