/// One action the app can do. The bloc calls it like a function: `await _login(email, password)` runs `call`.
///
/// TODO: `class CheckIn` that receives the abstract SessionsRepository (not the Impl) and has
///   Future<bool> call(String sessionId)
/// which delegates to the repository.
