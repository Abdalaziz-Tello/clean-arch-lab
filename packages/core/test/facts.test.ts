import { describe, it, expect } from 'vitest';
import { nodeParser } from './parser-node';
import { extractFacts } from '../src/facts';

const SRC = `
import 'dart:convert';
import 'package:http/http.dart' as http;
class AuthService {
  static const String baseUrl = 'https://api.hader.app';
  AuthService(this._dio, {required SharedPreferences prefs}) : _prefs = prefs;
  final Dio _dio;
  final SharedPreferences _prefs;
  Future<UserModel> login(String email, String password) async {
    try {
      final response = await http.post(Uri.parse('$baseUrl/auth/login'), body: jsonEncode({'email': email}));
      if (response.statusCode != 200) { throw Exception('x'); }
      final data = jsonDecode(response.body) as Map<String, dynamic>;
      await _prefs.setString('token', data['token'] as String);
      return UserModel.fromJson(data['user']);
    } on DioException catch (e) { emit(AuthFailure(e.message)); }
  }
}
void init() {
  sl.registerLazySingleton<Dio>(() => Dio());
  sl..registerFactory(() => AuthBloc(sl<AuthService>()));
  context.read<AuthBloc>().add(LoginPressed(email: 'a'));
}
`;

describe('facts', () => {
  it('extracts imports, classes, calls', async () => {
    const parser = await nodeParser();
    const f = extractFacts(parser.parse('lib/a.dart', SRC));
    expect(f.parsed.syntaxErrors).toEqual([]);
    expect(f.imports.map((i) => [i.uri, i.prefix])).toEqual([['dart:convert', undefined], ['package:http/http.dart', 'http']]);
    const c = f.classes[0];
    expect(c.name).toBe('AuthService');
    expect(c.fields.map((x) => [x.name, x.type, x.isStatic])).toEqual([['baseUrl', 'String', true], ['_dio', 'Dio', false], ['_prefs', 'SharedPreferences', false]]);
    expect(c.constructors[0].params.map((p) => [p.name, p.type, p.isThis, p.named])).toEqual([['_dio', undefined, true, false], ['prefs', 'SharedPreferences', false, true]]);
    expect(c.constructors[0].initializers[0].field).toBe('_prefs');
    const login = c.methods[0];
    expect(login.returnType).toBe('Future<UserModel>');
    expect(login.isAsync).toBe(true);
    expect(login.statusGuard).toBe(true);
    expect(login.calls.map((x) => x.callee)).toEqual(['http.post', 'Uri.parse', 'jsonEncode', 'Exception', 'jsonDecode', '_prefs.setString', 'UserModel.fromJson', 'emit', 'AuthFailure']);
    expect(login.calls.find((x) => x.name === 'post')!.inTry).toBe(true);
    expect(login.calls.find((x) => x.name === 'emit')!.inCatch).toBe(true);
    expect(login.tries[0].catches).toEqual(['DioException']);
    expect(login.indexReads.map((r) => [r.key, r.target])).toEqual([['token', 'data'], ['user', 'data']]);
    const init = f.functions[0];
    expect(init.calls.map((x) => [x.callee, x.typeArgs.join(), x.receiverTypeArg ?? ''])).toEqual([
      ['sl.registerLazySingleton', 'Dio', ''], ['Dio', '', ''], ['sl.registerFactory', '', ''], ['AuthBloc', '', ''], ['sl', 'AuthService', ''],
      ['context.read', 'AuthBloc', ''], ['context.read().add', '', 'AuthBloc'], ['LoginPressed', '', ''],
    ]);
  });
});
