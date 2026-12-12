/// The signed-in user. The server sends it inside the login response:
///
/// {
///   "token": "tok_...",
///   "user": { "id": "u_1", "name": "Sara Ali", "email": "sara@hader.test" }
/// }
class UserModel {
  // TODO 1: add three final String fields: id, name, email.

  // TODO 2: add a const constructor with required named parameters.

  // TODO 3: add `factory UserModel.fromJson(Map<String, dynamic> json)`
  // that reads the three keys exactly as the server spells them.
}
