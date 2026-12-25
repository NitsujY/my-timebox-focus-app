import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAndPromptOpenCodeSession, fetchOpenCodeSessionSummary, fetchOpenCodeSnapshot, fetchSingleServerSnapshot,
  openCodeClient, resolveOpenCodeBase, verifyServerConnection,
  OpenCodeConnectionError, OpenCodeHttpError, formAnswer, interruptOpenCodeSession, replyOpenCodeForm, replyOpenCodePermission,
  sendOpenCodePrompt, switchOpenCodeSessionModel, transitionJiraIssueStatus,
  formatTaskContextForCopy,
  parseTaskDescription,
  formatTaskDescription,
  deriveTaskMetaStatus,
} from '../src/opencode.ts';

test('Pages connects directly and uses the same endpoint and auth for HTTP and SSE', async t => {
  const oldWindow = globalThis.window;
  globalThis.window = { location: new URL('https://example.github.io/my-timebox-focus-app/') };
  t.after(() => {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  });
  const server = { id: 'pages', name: 'Pages', endpoint: '', password: 'test-only' };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push([url.origin + url.pathname, init.headers.get('authorization')]);
    if (url.pathname.endsWith('/event')) {
      return new Response('data: {"type":"server.connected"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    }
    return Response.json({ data: [] });
  });
  assert.equal(resolveOpenCodeBase(''), 'http://127.0.0.1:49374/api');
  assert.equal(resolveOpenCodeBase('/opencode-api'), 'http://127.0.0.1:49374/api');
  assert.throws(() => openCodeClient({ ...server, endpoint: 'unfinished.example' }), TypeError);
  const client = openCodeClient(server);
  await client.session.list();
  for await (const event of client.event.subscribe()) {
    assert.equal(event.type, 'server.connected');
    break;
  }
  const remote = { ...server, endpoint: 'https://remote.example/proxy/api/', password: '' };
  await openCodeClient(remote).session.active();
  const auth = `Basic ${btoa('opencode:test-only')}`;
  assert.deepEqual(requests, [
    ['http://127.0.0.1:49374/api/session', auth],
    ['http://127.0.0.1:49374/api/event', auth],
    ['https://remote.example/proxy/api/session/active', null],
  ]);
});

test('Vite bridge paths stay intact and verification surfaces HTTP 401', async t => {
  const server = { id: 'bridge', name: 'Bridge', endpoint: '/opencode-api' };
  const paths = [];
  t.mock.method(globalThis, 'fetch', async url => {
    paths.push(url.pathname);
    return new Response(null, { status: 401 });
  });
  const result = await verifyServerConnection(server);
  assert.equal(result.ok, false);
  assert.match(result.error, /HTTP 401/);
  assert.deepEqual(paths, ['/opencode-api/session', '/opencode-api/session/active']);
});

test('linked project question survives idle state and replies with typed values', async (t) => {
  const session = { id: 'ses_check', location: { directory: '/test project' } };
  const form = { id: 'form_check', sessionID: session.id, title: 'Review', fields: [
    { key: 'name', type: 'string', required: true, custom: true },
    { key: 'count', type: 'integer' },
    { key: 'confirmed', type: 'boolean' },
    { key: 'choices', type: 'multiselect' },
    { key: 'extra', type: 'string', when: [{ key: 'confirmed', op: 'eq', value: true }] },
  ] };
  let pending = true;
  let activeOK = true;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (pathname.endsWith('/reply')) {
      assert.deepEqual(JSON.parse(opts.body).answer, { name: 'custom', count: 0, confirmed: false, choices: ['a', 'b'] });
      pending = false;
      return new Response(null, { status: 204 });
    }
    if (pathname.endsWith('/session')) return Response.json({ data: [session] });
    if (pathname.endsWith('/active')) return Response.json({ data: pending ? {} : { ses_check: { type: 'running' } } }, { status: activeOK ? 200 : 503 });
    const scoped = searchParams.get('location[directory]') === session.location.directory;
    return Response.json({ data: pathname.endsWith('/form') && scoped && pending ? [form] : [] });
  });
  const read = () => fetchOpenCodeSnapshot(new Set([session.id]));
  assert.equal((await read()).sessions[0].status, 'question');
  assert.throws(() => formAnswer(form, {}), /Answer name/);
  await replyOpenCodeForm(session.id, form.id, formAnswer(form, {
    name: 'custom', count: '0', confirmed: 'false', choices: ['a', 'b'], extra: 'hidden',
  }));
  assert.equal((await read()).sessions[0].status, 'running');
  activeOK = false;
  assert.equal((await read()).connected, false);
});


test('a failed project lookup preserves its question without blocking running → review elsewhere', async (t) => {
  const server = { id: 'test', name: 'Test', endpoint: 'https://example.test/api' };
  const linked = new Set(['ses_main', 'ses_other']);
  const form = { id: 'form_other', sessionID: 'ses_other', fields: [] };
  let running = true;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith('/session')) {
      assert.equal(options.cache, 'no-store');
      assert.ok(options.signal instanceof AbortSignal);
      return Response.json({ data: [
        { id: 'ses_main', location: { directory: '/main' }, time: { idle: running ? 0 : 123 } },
        { id: 'ses_other', location: { directory: '/other' } },
      ] });
    }
    if (pathname.endsWith('/active')) return Response.json({ data: running ? { ses_main: { type: 'running' } } : {} });
    if (pathname.endsWith('/form') && searchParams.get('location[directory]') === '/other') {
      return running ? Response.json({ data: [form] }) : new Response(null, { status: 503 });
    }
    return Response.json({ data: [] });
  });
  const first = await fetchSingleServerSnapshot(server, linked);
  assert.deepEqual(first.sessions.map(s => s.status), ['running', 'question']);
  running = false;
  const next = await fetchSingleServerSnapshot(server, linked, first.sessions);
  assert.equal(next.ok, true);
  assert.deepEqual(next.sessions.map(s => s.status), ['ready', 'question']);
  assert.equal(next.sessions[1].form.id, form.id);
});

test('daily session workflow uses the V2 routes', async (t) => {
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (opts.method === 'POST') {
      writes.push([path.split('/').pop(), opts.body && JSON.parse(opts.body)]);
      if (/\/(model|command|reply)$/.test(path)) return new Response(null, { status: 204 });
      return Response.json({ data: { id: 'ses_check' } });
    }
    let data = [];
    if (path.endsWith('/command')) data = [{ name: 'review' }];
    if (path.endsWith('/skill')) data = [{ id: 'guide', name: 'guide' }];
    if (path.endsWith('/message')) data = [{ type: 'assistant', content: [{ type: 'text', text: 'Ready' }] }];
    return Response.json({ data });
  });
  const id = await createAndPromptOpenCodeSession({ directory: '/test', promptText: 'Start' });
  await switchOpenCodeSessionModel(id, 'test/model');
  await sendOpenCodePrompt(id, '/review changes');
  await sendOpenCodePrompt(id, 'Use @guide');
  await replyOpenCodePermission(id, 'request', 'once');
  await interruptOpenCodeSession(id);
  assert.deepEqual(writes.map(([route]) => route), ['session', 'prompt', 'model', 'command', 'prompt', 'reply', 'interrupt']);
  assert.equal(writes[3][1].name, 'review');
  assert.deepEqual(writes[4][1].skills, [{ id: 'guide' }]);
  assert.equal(writes[5][1].decision, 'once');
  assert.equal((await fetchOpenCodeSessionSummary(id)).lastAssistantText, 'Ready');
});


test('file attachments serialize cleanly for V2 prompt and parse in summary', async (t) => {
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (opts.method === 'POST') {
      writes.push([path.split('/').pop(), opts.body && JSON.parse(opts.body)]);
      return Response.json({ data: { id: 'ses_files' } });
    }
    if (path.endsWith('/message')) {
      return Response.json({
        data: [
          {
            id: 'msg_1',
            type: 'user',
            text: '',
            files: [{ name: 'shot.png', mime: 'image/png', data: 'AAAA', source: { type: 'inline' } }],
            time: { created: 1000 },
          },
        ],
      });
    }
    return Response.json({ data: [] });
  });

  const sampleFile = {
    uri: 'data:image/png;base64,AAAA',
    name: 'shot.png',
    mime: 'image/png',
    size: 4,
    source: { type: 'inline' },
  };
  const sid = await createAndPromptOpenCodeSession({
    directory: '/test',
    promptText: '',
    files: [sampleFile],
  });
  assert.equal(sid, 'ses_files');
  assert.deepEqual(writes[1], [
    'prompt',
    {
      text: '',
      files: [{ uri: 'data:image/png;base64,AAAA', name: 'shot.png', source: { type: 'inline' } }],
      delivery: 'steer',
    },
  ]);

  const summary = await fetchOpenCodeSessionSummary(sid);
  assert.equal(summary.turns.length, 1);
  assert.deepEqual(summary.turns[0].files, [{ name: 'shot.png', mime: 'image/png', data: 'AAAA' }]);
});


test('directory-scoped skills are fetched and attached on session start', async (t) => {
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const u = new URL(url, 'http://localhost');
    const path = u.pathname;
    if (opts?.method === 'POST') {
      writes.push([path.split('/').pop(), opts.body && JSON.parse(opts.body)]);
      return Response.json({ data: { id: 'ses_skill' } });
    }
    if (path.endsWith('/skill')) {
      const dir = u.searchParams.get('location[directory]');
      const data = dir === '/repo/project-a'
        ? [{ id: 'guide', name: 'guide' }, { id: 'local-only', name: 'local-only' }]
        : [{ id: 'guide', name: 'guide' }];
      return Response.json({ data });
    }
    return Response.json({ data: [] });
  });

  await createAndPromptOpenCodeSession({
    directory: '/repo/project-a',
    promptText: '/local-only run check',
  });
  assert.deepEqual(writes[1][1].skills, [{ id: 'local-only' }]);
});


test('dispatch distinguishes a rejected prompt from a connection failure', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { message: 'Unknown model' } }, { status: 422 }));
  await assert.rejects(sendOpenCodePrompt('ses_check', 'Start', 'local', { preserveForms: true }),
    (error) => error instanceof OpenCodeHttpError && error.status === 422 && /Unknown model/.test(error.message));
  request.mock.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(createAndPromptOpenCodeSession({ directory: '/test', promptText: 'Start' }),
    OpenCodeConnectionError);
});

test('an unreachable server is probed without fetching its models or projects', async (t) => {
  const paths = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    paths.push(new URL(url, 'http://localhost').pathname);
    throw new TypeError('Failed to fetch');
  });
  assert.equal((await fetchOpenCodeSnapshot()).connected, false);
  assert.ok(paths.length > 0);
  assert.ok(paths.every((path) => path.endsWith('/session')));
});


test('transitionJiraIssueStatus dispatches MCP helper session and parses JSON result', async (t) => {
  const deleted = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (opts?.method === 'DELETE') {
      deleted.push(path);
      return new Response(null, { status: 204 });
    }
    if (opts?.method === 'POST') {
      return Response.json({ data: { id: 'ses_jira_tr' } });
    }
    if (path.endsWith('/message')) {
      return Response.json({
        data: [{ type: 'assistant', content: [{ type: 'text', text: '{"ok": true, "status": "In Review"}' }] }],
      });
    }
    return Response.json({ data: [] });
  });

  const res = await transitionJiraIssueStatus({
    jiraKey: 'epic-42',
    targetStatuses: ['In Review', 'Done'],
  });
  assert.deepEqual(res, { ok: true, status: 'In Review', skipped: undefined, error: undefined });
  assert.ok(deleted.some((d) => d.endsWith('/session/ses_jira_tr')));
});

test('formatTaskContextForCopy formats task and OpenCode context cleanly', () => {
  const out = formatTaskContextForCopy({
    taskId: '8912345678',
    title: 'Fix OAuth refresh',
    projectName: 'mytodo',
    priority: 4,
    durationMinutes: 30,
    jiraKey: 'DEV-42',
    notes: 'Line 1\nLine 2',
    serverId: 'local',
    repo: 'my-timebox-focus-app',
    directory: '/tmp/app',
    sessionId: 'ses_abc123',
    lastAssistantText: 'Added refresh lock.',
  });
  assert.match(out, /\[TaskToRun Context\]/);
  assert.match(out, /- Todoist Task ID: 8912345678/);
  assert.match(out, /- Title: Fix OAuth refresh/);
  assert.match(out, /Project: mytodo \| Priority: p1 \| Duration: 30m \| Jira: DEV-42/);
  assert.match(out, /- Notes:\n  Line 1\n  Line 2/);
  assert.match(out, /- Session: ses_abc123 \(opencode -s ses_abc123\)/);
  assert.match(out, /Added refresh lock\./);
});

test('task meta status= round-trips and derives from section, queue, and session state', () => {
  const parsed = parseTaskDescription('Fix bug\n---\nCheck logs\n[opencode:srv=local status=running]');
  assert.equal(parsed.status, 'running');
  assert.equal(parsed.queued, false);
  assert.match(formatTaskDescription(parsed), /\[opencode:srv=local status=running\]$/);

  const queuedFromStatus = parseTaskDescription('[opencode:srv=local status=queued]');
  assert.equal(queuedFromStatus.status, 'queued');
  assert.equal(queuedFromStatus.queued, true);

  const roles = { focus: 'f', buffer: 'b', backlog: 'l', done: 'd' };
  assert.equal(deriveTaskMetaStatus({ section_id: 'd' }, roles, parsed, { status: 'running' }), 'done');
  assert.equal(deriveTaskMetaStatus({ section_id: 'f' }, roles, parsed, { status: 'running' }), 'running');
  assert.equal(deriveTaskMetaStatus({ section_id: 'f' }, roles, parsed, { status: 'ready' }), 'needs_you');
  assert.equal(deriveTaskMetaStatus({ section_id: 'l' }, roles, { ...parsed, queued: true }), 'queued');
  assert.equal(deriveTaskMetaStatus({ section_id: 'l' }, roles, { ...parsed, queued: false }), 'backlog');
});


test('task meta park=1 and wait= round-trip cleanly', () => {
  const withReason = formatTaskDescription({
    note: 'Check PR',
    prompt: '',
    repo: 'app',
    sessions: ['ses_1'],
    parked: true,
    wait: 'PR review',
  });
  assert.match(withReason, /wait=PR%20review/);
  const parsed = parseTaskDescription(withReason);
  assert.equal(parsed.parked, true);
  assert.equal(parsed.wait, 'PR review');

  const withoutReason = parseTaskDescription('[opencode:srv=local park=1]');
  assert.equal(withoutReason.parked, true);
  assert.equal(withoutReason.wait, undefined);
  assert.match(formatTaskDescription(withoutReason), /park=1/);
});
