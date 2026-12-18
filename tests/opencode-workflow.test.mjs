import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAndPromptOpenCodeSession, fetchOpenCodeSessionSummary, fetchOpenCodeSnapshot,
  OpenCodeConnectionError, OpenCodeHttpError, formAnswer, interruptOpenCodeSession, replyOpenCodeForm, replyOpenCodePermission,
  sendOpenCodePrompt, switchOpenCodeSessionModel, transitionJiraIssueStatus,
} from '../src/opencode.ts';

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


test('daily session workflow uses the V2 routes', async (t) => {
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (opts.method === 'POST') {
      writes.push([path.split('/').pop(), opts.body && JSON.parse(opts.body)]);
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
