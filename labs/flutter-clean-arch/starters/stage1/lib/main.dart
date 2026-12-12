import 'package:flutter/material.dart';

import 'package:hader/pages/login_page.dart';

void main() => runApp(const HaderApp());

class HaderApp extends StatelessWidget {
  const HaderApp({super.key});

  @override
  Widget build(BuildContext context) {
    return const MaterialApp(title: 'Hader', home: LoginPage());
  }
}
