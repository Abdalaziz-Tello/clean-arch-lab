import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:hader/features/auth/domain/usecases/login.dart';
import 'package:hader/features/auth/presentation/bloc/auth_event.dart';
import 'package:hader/features/auth/presentation/bloc/auth_state.dart';

class AuthBloc extends Bloc<AuthEvent, AuthState> {
  AuthBloc(this._login) : super(const AuthInitial()) {
    on<LoginPressed>(_onLoginPressed);
  }

  final Login _login;

  Future<void> _onLoginPressed(LoginPressed event, Emitter<AuthState> emit) async {
    emit(const AuthLoading());
    try {
      final user = await _login(event.email, event.password);
      emit(AuthSuccess(user));
    } catch (e) {
      emit(AuthFailure(e.toString()));
    }
  }
}
