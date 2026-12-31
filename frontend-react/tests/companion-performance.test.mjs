import {test} from 'node:test';
import assert from 'node:assert/strict';
import {QueryClient} from '@tanstack/react-query';
import {rangeOptions, refreshProgress} from '../src/lib/companionCalendar.js';
import {selectAccount} from '../src/lib/accountStorage.js';
import {editorKey, rememberDraft, recoverDraft, forgetDraft} from '../src/lib/companionDraftRecovery.js';

test('day reuses only fresh matching plan and date, including busy overlays', () => {
  const client=new QueryClient();
  const date='2027-03-01';
  const key=['companion-blocks','one',date,'2027-03-07'];
  const blocks=[{block_date:date},{block_date:'2027-03-02'}];
  client.setQueryData(key,{blocks,busy_blocks:blocks});
  const options=rangeOptions(client,'one',date,date);
  assert.deepEqual(options.initialData(),{blocks:[blocks[0]],busy_blocks:[blocks[0]]});
  assert.equal(options.initialDataUpdatedAt,client.getQueryState(key).dataUpdatedAt);
  assert.equal(rangeOptions(client,'two',date,date).initialData,undefined);
  assert.equal(rangeOptions(client,'one',date,'2027-03-09').initialData,undefined);
  client.setQueryData(['companion-plans'],{plans:[]});
  client.setQueryData(['companion-blocks','two',date,date],{blocks:[]});
  refreshProgress(client,'one',date);
  assert.equal(client.getQueryState(key).isInvalidated,true);
  assert.equal(client.getQueryState(['companion-plans']).isInvalidated,false);
  assert.equal(client.getQueryState(['companion-blocks','two',date,date]).isInvalidated,false);
  assert.equal(rangeOptions(client,'one',date,date).initialData,undefined);
  client.clear();
});

test('unchanged calendar reuses the exact response, changes and denied access do not',async t=>{
  const client=new QueryClient();
  const options=rangeOptions(client,'p','2027-03-01','2027-03-07');
  const tag='W/"1"';
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({blocks:[]},{headers:{ETag:tag}}));
  const first=await client.fetchQuery(options);
  fetch.mock.mockImplementation(async (url,opts)=>{
    assert.equal(opts.headers['If-None-Match'],tag);
    return new Response(null,{status:304});
  });
  assert.equal(await options.queryFn({}),first);
  fetch.mock.mockImplementation(async()=>Response.json({blocks:[{id:1}]}));
  assert.equal((await options.queryFn({})).blocks.length,1);
  fetch.mock.mockImplementation(async()=>Response.json({detail:'denied'},{status:403}));
  await assert.rejects(options.queryFn({}),/denied/);
  client.clear();
});

test('draft restoration respects user, version, locks, slot and discard',()=>{
  const store=new Map();
  globalThis.sessionStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  const key=editorKey({planId:'one',blockId:'A'});
  const draft={block_id:'A',plan_id:'one',version:4,segments:[{title:'Study'}]};
  try {
    selectAccount(1);
    rememberDraft(key,draft,'one',{mode:'day'});
    assert.deepEqual(recoverDraft(key,draft).draft,draft);
    selectAccount(2);
    assert.equal(recoverDraft(key,draft),null);
    selectAccount(1);
    assert.equal(recoverDraft(key,{...draft,version:5}),null);
    rememberDraft(key,draft,'one');
    assert.equal(recoverDraft(key,{...draft,locked:true}),null);
    rememberDraft(key,draft,'one');
    forgetDraft(key);
    assert.equal(recoverDraft(key,draft),null);
    assert.notEqual(editorKey({planId:'one',start:10}),editorKey({planId:'one',start:20}));
  } finally { selectAccount(null); delete globalThis.sessionStorage; }
});
