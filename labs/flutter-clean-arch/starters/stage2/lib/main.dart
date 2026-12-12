import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'package:hader/bloc/auth_bloc.dart';
import 'package:hader/core/dio_client.dart';
import 'package:hader/pages/login_page.dart';
import 'package:hader/services/auth_service.dart';

void main() => runApp(const HaderApp());

class HaderApp extends StatelessWidget {
  const HaderApp({super.key});

  @override
  Widget build(BuildContext context) {
    // Wiring by hand for now: DioClient -> AuthService -> AuthBloc. Stage 3 moves this into get_it.
    return BlocProvider(
      create: (_) => AuthBloc(AuthService(DioClient().dio)),
      child: const MaterialApp(title: 'Hader', home: LoginPage()),
    );
  }
}
