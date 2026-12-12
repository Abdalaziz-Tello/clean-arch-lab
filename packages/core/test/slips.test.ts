import { describe, it, expect, beforeAll } from 'vitest';
import { nodeParser } from './parser-node';
import { buildProject } from '../src/project';
import type { DartParser } from '../src/parser';

let parser: DartParser;
beforeAll(async () => { parser = await nodeParser(); });

const errorsOf = (src: string, installed = ['http', 'dio']) =>
  buildProject(parser, { 'lib/a.dart': src }, { appPackage: 'hader', installed })
    .diagnostics.filter((d) => d.code === 'undefined_named_parameter').map((d) => d.message);

describe('named-argument slips on HTTP clients', () => {
  it('http.post with `header:` suggests `headers`', () => {
    const m = errorsOf(`import 'package:http/http.dart' as http;
class A { Future<void> f() async { await http.post(Uri.parse('https://x.test/a'), header: {'Accept': 'application/json'}); } }`);
    expect(m).toHaveLength(1);
    expect(m[0]).toContain("The named parameter 'header' isn't defined for http.post");
    expect(m[0]).toContain('http.post has no parameter `header`; did you mean `headers`?');
  });

  it('http.post with `data:` says http takes `body:`', () => {
    const m = errorsOf(`import 'package:http/http.dart' as http;
class A { Future<void> f() async { await http.post(Uri.parse('https://x.test/a'), data: '{}'); } }`);
    expect(m[0]).toContain('http.post takes `body:`, not `data:`');
  });

  it('dio post with `body:` says Dio takes `data:`', () => {
    const m = errorsOf(`import 'package:dio/dio.dart';
class A { final Dio _dio = Dio(); Future<void> f() async { await _dio.post('/a', body: {'a': 1}); } }`);
    expect(m[0]).toContain("Dio's post takes `data:`, not `body:`");
  });

  it('dio get with `headers:` points to Options', () => {
    const m = errorsOf(`import 'package:dio/dio.dart';
class A { A(this._dio); final Dio _dio; Future<void> f() async { await _dio.get('/a', headers: {'A': 'b'}); } }`);
    expect(m[0]).toContain('options: Options(headers: {...})');
  });

  it('BaseOptions(baseURL:) and Options(header:) are caught, valid names are not', () => {
    const m = errorsOf(`import 'package:dio/dio.dart';
final dio = Dio(BaseOptions(baseURL: 'https://x.test', connectTimeout: const Duration(seconds: 5)));
class A { Future<void> f() async { await dio.post('/a', data: {}, options: Options(header: {}, receiveTimeout: const Duration(seconds: 1))); } }`);
    expect(m).toHaveLength(2);
    expect(m.join('\n')).toContain('did you mean `baseUrl`?');
    expect(m.join('\n')).toContain('Options has no parameter `header`; did you mean `headers`?');
  });

  it('correct calls produce no diagnostics', () => {
    expect(errorsOf(`import 'package:dio/dio.dart';
import 'package:http/http.dart' as http;
class A {
  final Dio _dio = Dio();
  Future<void> f() async {
    await _dio.post('https://x.test/a', data: {'a': 1}, queryParameters: {'q': 1}, options: Options(headers: {'Accept': 'application/json'}));
    await http.post(Uri.parse('https://x.test/a'), headers: {'Content-Type': 'application/json'}, body: '{}');
  }
}`)).toEqual([]);
  });
});
