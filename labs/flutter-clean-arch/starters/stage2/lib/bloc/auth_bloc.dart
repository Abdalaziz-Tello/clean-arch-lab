import 'package:hader/services/auth_service.dart';

// TODO: after `flutter pub add flutter_bloc`, make this `extends Bloc<AuthEvent, AuthState>`,
// start in AuthInitial, and register `on<LoginPressed>(...)`.
class AuthBloc {
  AuthBloc(this._auth);

  final AuthService _auth;
}
