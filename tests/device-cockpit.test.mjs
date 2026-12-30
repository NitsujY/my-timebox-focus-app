import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeviceHudPayload,
  hudSignature,
  makeTestPermissionPayload,
  parseDeviceEventLine,
  sanitizeDeviceText,
  TEST_PERMISSION_ID,
} from '../src/lib/hardware/cockpitProtocol.ts';

test('sanitizeDeviceText normalizes unicode typography, strips non-ASCII, and truncates cleanly', () => {
  assert.equal(sanitizeDeviceText('  Fix “OAuth” — race → prod  ', 40), 'Fix "OAuth" - race -> prod');
  assert.equal(sanitizeDeviceText('測試任務 🚀 Deploy API', 40), 'Deploy API');
  assert.equal(sanitizeDeviceText('abcdefghijklmnopqrstuvwxyz', 10), 'abcdefg...');
  assert.equal(sanitizeDeviceText('', 20), '');
});

test('parseDeviceEventLine parses v2 timer events and v3 cockpit/permission events', () => {
  assert.deepEqual(parseDeviceEventLine('EVT extend', 's1'), {
    type: 'extend',
    minutes: 5,
    session: 's1',
  });
  assert.deepEqual(parseDeviceEventLine('EVT logstop', 's1'), { type: 'logstop', session: 's1' });
  assert.deepEqual(parseDeviceEventLine('EVT complete', 's1'), { type: 'complete', session: 's1' });
  assert.deepEqual(parseDeviceEventLine('EVT runqueue'), { type: 'runqueue' });
  assert.deepEqual(parseDeviceEventLine('EVT stop'), { type: 'stop' });
  assert.deepEqual(parseDeviceEventLine('EVT focus:needs'), { type: 'focus', lane: 'needs' });
  assert.deepEqual(parseDeviceEventLine('EVT focus:running'), { type: 'focus', lane: 'running' });
  assert.deepEqual(parseDeviceEventLine('EVT focus:review'), { type: 'focus', lane: 'review' });
  assert.deepEqual(parseDeviceEventLine('EVT perm:req_123:once'), {
    type: 'perm',
    permId: 'req_123',
    decision: 'once',
  });
  // Permission IDs containing colons should still parse using lastIndexOf(':')
  assert.deepEqual(parseDeviceEventLine('EVT perm:srv:perm:42:always'), {
    type: 'perm',
    permId: 'srv:perm:42',
    decision: 'always',
  });
  assert.deepEqual(parseDeviceEventLine(`EVT perm:${TEST_PERMISSION_ID}:reject`), {
    type: 'perm',
    permId: TEST_PERMISSION_ID,
    decision: 'reject',
  });

  // Noise & malformed lines ignored
  assert.equal(parseDeviceEventLine('[TOUCH] x=100 y=200'), null);
  assert.equal(parseDeviceEventLine('EVT focus:unknown'), null);
  assert.equal(parseDeviceEventLine('EVT perm:onlyid'), null);
  assert.equal(parseDeviceEventLine('EVT perm:id:maybe'), null);
});

test('buildDeviceHudPayload counts agent lanes, server health, selected task, and linked permission', () => {
  const focusTasks = [
    {
      id: 't-needs',
      content: 'Fix OAuth refresh race',
      description: '[opencode:srv=devbox ses=ses-1]',
      priority: 4,
      section_id: 'sec-focus',
    },
    {
      id: 't-run',
      content: 'Refactor billing pipeline',
      description: '[opencode:srv=local ses=ses-2]',
      priority: 3,
      section_id: 'sec-focus',
    },
    {
      id: 't-rev',
      content: 'Review PR comments',
      description: '[opencode:srv=homelab ses=ses-3]',
      priority: 2,
      section_id: 'sec-focus',
    },
  ];
  const ocSessions = [
    {
      id: 'ses-1',
      title: 'Fix OAuth',
      directory: '/work/app',
      repoShort: 'app',
      serverId: 'devbox',
      serverName: 'Devbox',
      status: 'question',
      updatedAt: 300,
      permission: {
        id: 'perm-1',
        sessionID: 'ses-1',
        action: 'bash',
        resources: ['npm test', 'tests/auth.test.mjs'],
      },
    },
    {
      id: 'ses-2',
      title: 'Billing',
      directory: '/work/billing',
      repoShort: 'billing',
      serverId: 'local',
      serverName: 'Local',
      status: 'running',
      updatedAt: 200,
    },
    {
      id: 'ses-3',
      title: 'PR Review',
      directory: '/work/app',
      repoShort: 'app',
      serverId: 'homelab',
      serverName: 'Homelab',
      status: 'ready',
      updatedAt: 100,
    },
  ];
  const servers = [
    { id: 'local', name: 'Local', endpoint: '', enabled: true },
    { id: 'devbox', name: 'Devbox', endpoint: 'https://devbox.local', enabled: true },
    { id: 'homelab', name: 'Homelab', endpoint: 'https://home.local', enabled: true },
    { id: 'disabled-srv', name: 'Off', endpoint: 'https://off.local', enabled: false },
  ];

  const payload = buildDeviceHudPayload({
    focusTasks,
    bufferTasks: [],
    focusCap: 3,
    queuedCount: 2,
    expandedId: 't-run',
    ocSessions,
    servers,
    serverOnlineById: { local: true, devbox: true, homelab: false },
  });

  assert.equal(payload.needs, 1);
  assert.equal(payload.running, 1);
  assert.equal(payload.review, 1);
  assert.equal(payload.queued, 2);
  assert.equal(payload.focus, 3);
  assert.equal(payload.cap, 3);
  assert.deepEqual(payload.sel, {
    id: 't-run',
    title: 'Refactor billing pipeline',
    srv: 'local',
    st: 'running',
  });
  assert.deepEqual(payload.srvs, [
    { id: 'local', ok: 1 },
    { id: 'devbox', ok: 1 },
    { id: 'homelab', ok: 0 },
  ]);
  assert.deepEqual(payload.perm, {
    id: 'perm-1',
    sid: 'ses-1',
    srv: 'devbox',
    task: 'Fix OAuth refresh race',
    act: 'bash',
    res: 'npm test tests/auth.test.mjs',
  });
  assert.equal(typeof hudSignature(payload), 'string');
});

test('buildDeviceHudPayload falls back to unlinked session permission and respects testPermission override', () => {
  const unlinkedSessions = [
    {
      id: 'ses-unlinked',
      title: 'Quick infra check',
      directory: '/tmp',
      repoShort: 'infra',
      serverId: 'homelab',
      serverName: 'Homelab',
      status: 'question',
      updatedAt: 500,
      permission: {
        id: 'perm-unlinked',
        sessionID: 'ses-unlinked',
        action: 'edit',
        resources: ['docker-compose.yml'],
      },
    },
  ];

  const fromUnlinked = buildDeviceHudPayload({
    focusTasks: [],
    bufferTasks: [],
    focusCap: 3,
    queuedCount: 0,
    expandedId: null,
    ocSessions: unlinkedSessions,
    servers: [],
    serverOnlineById: {},
  });
  assert.equal(fromUnlinked.perm?.id, 'perm-unlinked');
  assert.equal(fromUnlinked.perm?.srv, 'homelab');
  assert.equal(fromUnlinked.perm?.task, 'Quick infra check');

  const testPerm = makeTestPermissionPayload();
  const overridden = buildDeviceHudPayload({
    focusTasks: [],
    bufferTasks: [],
    focusCap: 3,
    queuedCount: 0,
    expandedId: null,
    ocSessions: unlinkedSessions,
    servers: [],
    serverOnlineById: {},
    testPermission: testPerm,
  });
  assert.equal(overridden.perm?.id, TEST_PERMISSION_ID);
});
