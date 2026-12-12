sealed class AuthEvent {
  const AuthEvent();
}

final class LoginPressed extends AuthEvent {
  const LoginPressed({required this.email, required this.password});

  final String email;
  final String password;
}
