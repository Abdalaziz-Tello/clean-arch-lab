import 'package:flutter/material.dart';

import 'package:hader/models/user_model.dart';
import 'package:hader/services/auth_service.dart';

class LoginPage extends StatefulWidget {
  const LoginPage({super.key});

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final _email = TextEditingController(text: 'sara@hader.test');
  final _password = TextEditingController();
  final _auth = AuthService();
  bool _loading = false;
  String? _error;
  UserModel? _user;

  Future<void> _login() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final user = UserModel(id: '1', name: 'x', email: _email.text);
      setState(() => _user = user);
      print('Welcome ${user.name}');
    } catch (e) {
      setState(() => _error = e.toString());
      print('Login error: $e');
    } finally {
      setState(() => _loading = false);
    }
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
