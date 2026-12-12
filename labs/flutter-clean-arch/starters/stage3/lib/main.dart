import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'package:hader/bloc/auth_bloc.dart';
import 'package:hader/bloc/sessions_bloc.dart';
import 'package:hader/core/injection.dart';
import 'package:hader/pages/login_page.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await configureDependencies();
  runApp(const HaderApp());
}

class HaderApp extends StatelessWidget {
  const HaderApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MultiBlocProvider(
      providers: [
        BlocProvider(create: (_) => getIt<AuthBloc>()),
        BlocProvider(create: (_) => getIt<SessionsBloc>()),
      ],
      child: const MaterialApp(title: 'Hader', home: LoginPage()),
    );
  }
}
