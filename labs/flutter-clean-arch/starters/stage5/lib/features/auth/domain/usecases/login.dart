/// One action the app can do. The bloc calls it like a function: `await _login(email, password)` runs `call`.
///
/// TODO: `class Login` that receives the abstract AuthRepository (not the Impl) and has
///   Future<User> call(String email, String password)
/// which delegates to the repository.
