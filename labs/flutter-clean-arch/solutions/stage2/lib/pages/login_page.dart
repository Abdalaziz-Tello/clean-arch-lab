import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'package:hader/bloc/auth_bloc.dart';
import 'package:hader/bloc/auth_event.dart';
import 'package:hader/bloc/auth_state.dart';

class LoginPage extends StatefulWidget {
  const LoginPage({super.key});

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final _email = TextEditingController(text: 'sara@hader.test');
  final _password = TextEditingController();

  void _login() {
    context.read<AuthBloc>().add(LoginPressed(email: _email.text, password: _password.text));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Hader')),
      body: Padding(
        padding: const EdgeInsets.all(24),
        child: BlocBuilder<AuthBloc, AuthState>(
          builder: (context, state) {
            return Column(
              children: [
                TextField(controller: _email, decoration: const InputDecoration(labelText: 'Email')),
                TextField(controller: _password, obscureText: true, decoration: const InputDecoration(labelText: 'Password')),
                const SizedBox(height: 16),
                ElevatedButton(
                  onPressed: state is AuthLoading ? null : _login,
                  child: state is AuthLoading ? const CircularProgressIndicator() : const Text('Log in'),
                ),
                if (state is AuthFailure) Text(state.message, style: const TextStyle(color: Colors.red)),
                if (state is AuthSuccess) Text('Welcome, ${state.user.name}'),
              ],
            );
          },
        ),
      ),
    );
  }
}
