import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveTitleFromPrompt, parseAdd, resolveTaskTriage, sortTasks } from '../src/lib/todoist/helpers.ts';
import { detectRoleMap, mergeRemoteTasks } from '../src/lib/todoist/sync.ts';
import { sessionComment } from '../src/lib/todoist/api.ts';

test('parseAdd extracts duration, section, priority, server, repo, and inline prompt', () => {
  const sections = { focus: 'sec_f', backlog: 'sec_b' };
  const servers = [
    { id: 'local', name: 'Local', endpoint: '', repos: [{ label: 'vyond/devops', dir: '/devops' }] },
    { id: 'devbox', name: 'Cloud Devbox', endpoint: 'https://devbox.test/api', repos: [{ label: 'vyond/eks-manifest', dir: '/eks' }] },
  ];
  const parsed = parseAdd('Fix VPN 15m #Focus p1 ~devbox @eks-manifest // check ingress.yaml', sections, servers);
  assert.deepEqual(parsed, {
    content: 'Fix VPN',
    duration: 15,
    priority: 4,
    sectionName: 'Focus',
    server: 'devbox',
    repo: 'vyond/eks-manifest',
    prompt: 'check ingress.yaml',
  });
});

test('deriveTitleFromPrompt skips leading URLs and logs and clips cleanly', () => {
  assert.equal(deriveTitleFromPrompt('https://example.com/123\n# Fix OAuth refresh race'), 'Fix OAuth refresh race');
  assert.equal(deriveTitleFromPrompt('   '), 'Agent task');
});

test('sortTasks orders by priority desc, due asc, then added_at desc', () => {
  const sorted = sortTasks([
    { id: '1', content: 'older p1', priority: 4, added_at: '2026-01-01T00:00:00Z' },
    { id: '2', content: 'newer p1', priority: 4, added_at: '2026-01-02T00:00:00Z' },
    { id: '3', content: 'low', priority: 1, due: { date: '2026-01-01' } },
  ]);
  assert.deepEqual(sorted.map((t) => t.id), ['2', '1', '3']);
});

test('detectRoleMap auto-detects sections and drops stale mappings', () => {
  const list = [{ id: 's1', name: 'Today' }, { id: 's2', name: 'Done' }, { id: 's3', name: 'Waiting' }];
  const map = { today: 's1', done: 's2', waiting: 's3' };
  const roles = detectRoleMap({ focus: 'stale_id', buffer: 'gone' }, list, map);
  assert.deepEqual(roles, { focus: 's1', waiting: 's3', done: 's2' });
});

test('mergeRemoteTasks preserves locally linked OpenCode sessions before remote propagation', () => {
  const prev = [
    { id: '10', content: 'Task', priority: 1, description: 'Note\n[opencode:srv=local ses=ses_123]' },
    { id: 'tmp-1', content: 'Offline', priority: 1 },
  ];
  const remote = [{ id: '10', content: 'Task', priority: 1, description: 'Note' }];
  const merged = mergeRemoteTasks(prev, remote);
  assert.equal(merged.length, 2);
  assert.match(merged[0].description, /ses=ses_123/);
  assert.equal(merged[1].id, 'tmp-1');
});

test('resolveTaskTriage maps session states and sessionComment includes AI runtime', () => {
  const task = { id: '1', content: 'DEV-9 Fix', priority: 1, description: '[opencode:ses=ses_a]' };
  assert.equal(resolveTaskTriage(task, []).triage, 'queued');
  assert.equal(resolveTaskTriage(task, [{ id: 'ses_a', title: 'x', directory: '', repoShort: '', serverId: 'local', serverName: 'Local', status: 'running', updatedAt: 1 }]).triage, 'working');
  assert.equal(resolveTaskTriage(task, [{ id: 'ses_a', title: 'x', directory: '', repoShort: '', serverId: 'local', serverName: 'Local', status: 'ready', updatedAt: 1 }]).triage, 'needs_you');
  const comment = sessionComment({
    task_id: '1',
    task_name: 'Fix',
    planned_minutes: 25,
    actual_minutes: 20,
    agent_minutes: 5,
    opencode_sessions: ['ses_a'],
    repo: 'app',
    completed: true,
    timestamp: Date.UTC(2026, 0, 10),
  });
  assert.match(comment, /planned 25m · actual 20m · ai 5m · ✓ completed · 🔗 ses_a \(app\)/);
});
