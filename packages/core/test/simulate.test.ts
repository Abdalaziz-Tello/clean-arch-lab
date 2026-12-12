import { describe, it, expect, beforeAll } from 'vitest';
import { nodeParser } from './parser-node';
import { buildProject } from '../src/project';
import { simulate, ALL_NODES, type SimEnv } from '../src/simulate';
import { makeT } from '../src/strings';
import { emptyDevice } from '../src/device';
import type { DartParser } from '../src/parser';
import type { HopSpec, LabDefinition, ServerDefinition, StageDefinition } from '../src/lab-schema';

const SERVICE = `
import 'package:dio/dio.dart';

class AuthService {
  AuthService(this._dio);

  final Dio _dio;

  Future<void> login(String email, String password) async {
    await _dio.post('https://api.test/auth/login', data: {'email': email, 'password': password});
  }
}
`;

const server: ServerDefinition = {
  baseUrl: 'https://api.test',
  latency: 10,
  data: { users: [{ email: 'a@test', password: 'right', token: 't', user: { id: 'u', name: 'A' } }] },
  routes: [{
    method: 'POST', path: '/auth/login', requiredBody: ['email', 'password'],
    handler: { type: 'credentials', collection: 'users', match: ['email', 'password'], respond: { token: '$.token' }, failStatus: 401, failBody: { message: 'no' } },
  }],
} as unknown as ServerDefinition;

const ref = { file: 'lib/auth_service.dart', class: 'AuthService', method: 'login' };

function stageWith(hops: HopSpec[]): StageDefinition {
  return {
    id: 'stage1', title: { en: 's', ar: 's' }, nodes: ['ui', 'service', 'server'], allowedPackages: [], files: {}, checks: [],
    steps: [{ id: 'only', title: { en: 's', ar: 's' }, instructions: { en: '', ar: '' }, files: {}, checks: [] }],
    scenarios: [{ id: 'login', title: { en: 'login', ar: 'login' }, inputs: { email: 'a@test', password: 'wrong' }, hops }],
  } as unknown as StageDefinition;
}

let parser: DartParser;
beforeAll(async () => { parser = await nodeParser(); });

function run(hops: HopSpec[]) {
  const stage = stageWith(hops);
  const lab = { nodeLabels: Object.fromEntries(ALL_NODES.map((n) => [n, { en: n, ar: n }])) } as unknown as LabDefinition;
  const project = buildProject(parser, { 'lib/auth_service.dart': SERVICE }, { appPackage: 'app', installed: ['dio'] });
  const env: SimEnv = {
    lab, stage, stepIndex: 0, project, server, locale: 'en', now: '2026-12-11T09:00:00.000',
    check: (id) => ({ id, status: 'pass', label: id }), t: makeT('en'),
  };
  return simulate(env, 'login', true, emptyDevice());
}

const L = (s: string) => ({ en: s, ar: s });

describe('simulate: uncaught exceptions', () => {
  it('emits no hops past an uncaught throw unless they handle the error', () => {
    const r = run([
      { from: 'service', to: 'server', kind: 'request', label: L('POST'), step: 'only', action: { type: 'http', ref, expect: 200 } },
      // code after the await: never runs once dio threw
      { from: 'service', to: 'ui', kind: 'return', label: L('after throw'), step: 'only' },
      { from: 'service', to: 'ui', kind: 'return', label: L('after throw, online'), step: 'only', when: ['online'] },
    ]);
    const labels = r.trace.hops.map((h) => h.label);
    expect(labels).not.toContain('after throw');
    expect(labels).not.toContain('after throw, online');
    expect(r.complete).toBe(false);
    expect(r.trace.stoppedAt?.reason).toMatch(/401|bad response/);
  });

  it('runs the error-handling hops and continues once the error is handled', () => {
    const r = run([
      { from: 'service', to: 'server', kind: 'request', label: L('POST'), step: 'only', action: { type: 'http', ref, expect: 401 } },
      { from: 'service', to: 'ui', kind: 'return', label: L('skipped'), step: 'only' },
      { from: 'service', to: 'ui', kind: 'return', label: L('caught'), step: 'only', when: ['error'] },
      { from: 'ui', to: 'ui', kind: 'call', label: L('after catch'), step: 'only' },
    ]);
    const labels = r.trace.hops.map((h) => h.label);
    expect(labels).not.toContain('skipped');
    expect(labels).toContain('caught');
    expect(labels).toContain('after catch');
    expect(r.complete).toBe(true);
  });
});
