import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../scripts/app.mjs';
const env = {APP_ORIGIN:'https://folio.example'};
const get = path => handle(new Request(env.APP_ORIGIN + path),env,()=>null);

test('the iPhone workspace opens allowed routes and preserves the requested destination',async()=>{
  const response=await get('/api/mobile-workspace?page=/planner');
  assert.equal(response.status,303);
  assert.equal(response.headers.get('location'),'/planner');
  assert.match(response.headers.getSetCookie().join(' '),/__Host-folio_mobile_page=.*HttpOnly/);
  assert.equal((await get('/api/mobile-workspace?page=https://example.org')).status,400);
});

test('unknown page URLs return 404 and personal responses stay private',async()=>{
  assert.equal((await get('/missing-page')).status,404);
  const response=await get('/api/config');
  assert.equal(response.headers.get('cache-control'),'no-store');
});
