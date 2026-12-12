import 'package:hader/features/sessions/domain/entities/session.dart';

class SessionModel {
  final String id;
  final String title;
  final String room;
  final String startsAt;

  const SessionModel({required this.id, required this.title, required this.room, required this.startsAt});

  factory SessionModel.fromJson(Map<String, dynamic> json) {
    return SessionModel(
      id: json['id'] as String,
      title: json['title'] as String,
      room: json['room'] as String,
      startsAt: json['startsAt'] as String,
    );
  }

  Map<String, dynamic> toJson() => {'id': id, 'title': title, 'room': room, 'startsAt': startsAt};

  Session toEntity() {
    return Session(id: id, title: title, room: room, startsAt: startsAt);
  }
}
