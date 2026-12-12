import 'package:equatable/equatable.dart';
import 'package:hader/features/auth/data/models/user_model.dart';

class User extends Equatable {
  const User({required this.id, required this.name, required this.email});

  final String id;
  final String name;
  final String email;

  factory User.fromModel(UserModel m) => User(id: m.id, name: m.name, email: m.email);

  @override
  List<Object?> get props => [id, name, email];
}
