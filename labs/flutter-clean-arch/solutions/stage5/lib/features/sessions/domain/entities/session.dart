import 'package:equatable/equatable.dart';

class Session extends Equatable {
  const Session({required this.id, required this.title, required this.room, required this.startsAt});

  final String id;
  final String title;
  final String room;
  final String startsAt;

  @override
  List<Object?> get props => [id, title, room, startsAt];
}
