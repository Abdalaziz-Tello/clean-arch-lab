import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'package:hader/bloc/sessions_bloc.dart';
import 'package:hader/bloc/sessions_event.dart';
import 'package:hader/bloc/sessions_state.dart';

class SessionsPage extends StatefulWidget {
  const SessionsPage({super.key});

  @override
  State<SessionsPage> createState() => _SessionsPageState();
}

class _SessionsPageState extends State<SessionsPage> {
  @override
  void initState() {
    super.initState();
    context.read<SessionsBloc>().add(const LoadSessions());
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text("Today's sessions")),
      body: BlocBuilder<SessionsBloc, SessionsState>(
        builder: (context, state) {
          if (state is SessionsError) return Center(child: Text(state.message));
          if (state is SessionsLoaded) {
            return ListView(
              children: state.sessions.map((s) => ListTile(title: Text(s.title), subtitle: Text(s.room))).toList(),
            );
          }
          return const Center(child: CircularProgressIndicator());
        },
      ),
    );
  }
}
