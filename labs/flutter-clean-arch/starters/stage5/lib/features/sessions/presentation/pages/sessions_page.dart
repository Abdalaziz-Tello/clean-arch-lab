import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'package:hader/features/sessions/presentation/bloc/sessions_bloc.dart';
import 'package:hader/features/sessions/presentation/bloc/sessions_event.dart';
import 'package:hader/features/sessions/presentation/bloc/sessions_state.dart';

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
      appBar: AppBar(
        title: const Text("Today's sessions"),
        actions: [
          IconButton(
            icon: const Icon(Icons.sync),
            onPressed: () => context.read<SessionsBloc>().add(const SyncPendingRequested()),
          ),
        ],
      ),
      body: BlocBuilder<SessionsBloc, SessionsState>(
        builder: (context, state) {
          if (state is SessionsError) return Center(child: Text(state.message));
          if (state is CheckInQueued) return Center(child: Text('Saved offline: ${state.sessionId}'));
          if (state is CheckInSuccess) return Center(child: Text('Checked in: ${state.sessionId}'));
          if (state is SyncCompleted) return Center(child: Text('Synced ${state.count} check-ins'));
          if (state is SessionsLoaded) {
            return ListView(
              children: state.sessions
                  .map((s) => ListTile(
                        title: Text(s.title),
                        subtitle: Text(s.room),
                        trailing: TextButton(
                          onPressed: () => context.read<SessionsBloc>().add(CheckInPressed(s.id)),
                          child: const Text('Check in'),
                        ),
                      ))
                  .toList(),
            );
          }
          return const Center(child: CircularProgressIndicator());
        },
      ),
    );
  }
}
