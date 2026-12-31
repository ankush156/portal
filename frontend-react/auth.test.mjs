import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validRecoverySession, logoutUser } from './src/lib/supabase.js';

test('reset requires the matching recovery session', () => {
  const session = { user: { id: 'test' }, access_token: 'current' };
  for (const [params, expected] of [
    ['type=recovery&access_token=current', true],
    ['type=recovery&access_token=other', false],
    ['type=recovery', false],
    ['type=signup&access_token=current', false],
  ]) assert.equal(validRecoverySession(new URLSearchParams(params), session), expected);
});

test('logout stops on network errors, server failures and a still-active cookie', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('offline'); });
  await assert.rejects(logoutUser(), /offline/);
  fetch.mock.mockImplementation(async () => new Response('', {status: 500}));
  await assert.rejects(logoutUser(), /Logout failed/);
  fetch.mock.mockImplementation(async () => Response.json({ success: true }));
  await assert.rejects(logoutUser(), /Could not confirm logout/);
});

test('successful logout verifies the server cookie before redirecting', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async path => {
    calls.push(path);
    if (path === '/api/auth/logout') return Response.json({ success: true });
    if (path === '/api/auth/active') return new Response('', { status: 401 });
    return Response.json({ supabaseUrl: 'https://example.org', supabaseAnonKey: 'test' });
  });
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {configurable:true, value:{setItem(){},removeItem(){},getItem(){return null;}}});
  globalThis.location = { search: '', hash: '' };
  globalThis.window = { location: { replace: path => calls.push(path) } };
  try {
    await logoutUser();
    assert.deepEqual(calls.slice(0, 2), ['/api/auth/logout', '/api/auth/active']);
    assert.equal(calls.at(-1), '/login?logged_out=1');
  } finally {
    if (storageDescriptor) Object.defineProperty(globalThis,'localStorage',storageDescriptor);
    else delete globalThis.localStorage;
    delete globalThis.window;
    delete globalThis.location;
  }
});

import {selectAccount, tabStore, preferences, endAccount, inPeriod} from './src/lib/accountStorage.js';
import {restoreDraft} from './src/lib/checkpoint.js';

test('account and practice keys isolate storage, logout clears tab drafts', () => {
  function storage() {
    return {getItem(key) {return this[key] ?? null;}, setItem(key, value){this[key]=value;}, removeItem(key){delete this[key];}};
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage()});
  globalThis.sessionStorage=storage();
  globalThis.location={pathname:'/practice/session/one',search:''};
  try {
    selectAccount(1);
    preferences.setItem('companion_last_plan','first');
    const path=location.pathname;
    tabStore.setItem('checkpoint:'+path,JSON.stringify({time:Date.now(),handoff:{path,ids:['q'],totalTimerSeconds:9,isPaused:true}}));
    const qs=[{questionId:'q'}];
    assert.equal(restoreDraft(null,qs).totalTimerSeconds,9);
    assert.equal(restoreDraft(null,[{questionId:'other'}]),null);
    location.pathname='/practice/session/two';
    assert.equal(restoreDraft(null,qs),null);
    location.pathname=path;
    selectAccount(2);
    assert.equal(restoreDraft(null,qs),null);
    assert.equal(preferences.getItem('companion_last_plan'),null);
    selectAccount(1);
    endAccount();
    selectAccount(1);
    assert.equal(restoreDraft(null,qs),null);
  } finally {
    endAccount();
    delete globalThis.sessionStorage;
    delete globalThis.location;
    if (original) Object.defineProperty(globalThis,'localStorage',original);
    else delete globalThis.localStorage;
  }
});

test('practice periods start at local midnight, Monday and the first day', () => {
  const now = new Date(2026, 11, 2, 12);
  assert.equal(inPeriod(new Date(2026,10,29,23,59),'week',now),false);
  assert.equal(inPeriod(new Date(2026,10,30),'week',now),true);
  assert.equal(inPeriod(new Date(2026,10,30),'month',now),false);
  assert.equal(inPeriod(new Date(2026,11,1),'month',now),true);
  assert.equal(inPeriod(new Date(2026,11,1,23,59),'day',now),false);
  assert.equal(inPeriod(new Date(2026,11,2,10),'day',now),true);
});
