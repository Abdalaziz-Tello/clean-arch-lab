import 'package:hader/models/user_model.dart';

/// Everything the login screen can show.
sealed class AuthState {
  const AuthState();
}

final class AuthInitial extends AuthState {
  const AuthInitial();
}

// TODO: add AuthLoading, AuthSuccess(UserModel user) and AuthFailure(String message), all extending AuthState.
