import 'package:flutter/material.dart';

import 'package:hader/models/user_model.dart';
// TODO: import the AuthService.

class LoginPage extends StatefulWidget {
  const LoginPage({super.key});

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final _email = TextEditingController(text: 'sara@hader.test');
  final _password = TextEditingController();
  // TODO: create the AuthService this page uses.
  bool _loading = false;
  String? _error;
  UserModel? _user;

  Future<void> _login() async {
    // TODO: show the spinner, call login(), then show the user or the error.
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Hader')),
      body: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            TextField(controller: _email, decoration: const InputDecoration(labelText: 'Email')),
            TextField(controller: _password, obscureText: true, decoration: const InputDecoration(labelText: 'Password')),
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: _loading ? null : _login,
              child: _loading ? const CircularProgressIndicator() : const Text('Log in'),
            ),
            if (_error != null) Text(_error!, style: const TextStyle(color: Colors.red)),
            if (_user != null) Text('Welcome, ${_user!.name}'),
          ],
        ),
      ),
    );
  }
}
