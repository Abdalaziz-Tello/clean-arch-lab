import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:hader/bloc/auth_event.dart';
import 'package:hader/bloc/auth_state.dart';
import 'package:hader/services/auth_service.dart';

class AuthBloc extends Bloc<AuthEvent, AuthState> {
  AuthBloc(this._auth) : super(const AuthInitial()) {
    on<LoginPressed>(_onLoginPressed);
  }

  final AuthService _auth;

  Future<void> _onLoginPressed(LoginPressed event, Emitter<AuthState> emit) async {
    emit(const AuthLoading());
    try {
      final user = await _auth.login(event.email, event.password);
      emit(AuthSuccess(user));
    } catch (e) {
      emit(AuthFailure(e.toString()));
    }
  }
}
