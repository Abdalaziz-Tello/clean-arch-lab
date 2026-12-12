/// One action the app can do. The bloc calls it like a function: `await _login(email, password)` runs `call`.
///
/// TODO: `class GetTodaySessions` that receives the abstract SessionsRepository (not the Impl) and has
///   Future<List<Session>> call()
/// which delegates to the repository.
