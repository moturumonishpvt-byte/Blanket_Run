// Read-only API smoke test. Optional access tokens must stay in process memory.
import assert from 'node:assert/strict';

const base = 'https://73u6dvjwch.execute-api.ap-southeast-2.amazonaws.com/api';
const origin = 'https://blanket-run-8bvwmg.amplify.app';
async function check(path, status, token, method = 'GET') {
  const headers = { Origin: origin };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (method === 'OPTIONS') {
    headers['Access-Control-Request-Method'] = 'POST';
    headers['Access-Control-Request-Headers'] = 'authorization,content-type,idempotency-key';
  }
  const res = await fetch(base + path, { method, headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.equal(res.status, status, method + ' ' + path);
  console.log(method, path, status);
  if (method === 'OPTIONS') {
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
    const allowed = res.headers.get('access-control-allow-headers').toLowerCase().split(/,\s*/);
    for (const h of ['authorization','content-type','idempotency-key']) assert(allowed.includes(h));
    for (const m of ['GET','PATCH','POST']) assert(res.headers.get('access-control-allow-methods').includes(m));
  } else if (status === 200) {
    const data = await res.json();
    if (path === '/health') assert.equal(data.ok, true);
    else if (path === '/state') assert(data.overview.kpis && Array.isArray(data.inventory));
    else assert(Array.isArray(data));
  }
}
await check('/health', 200);
await check('/state', 401);
await check('/state', 401, 'invalid');
await check('/donations', 204, null, 'OPTIONS');
for (const [env, paths] of Object.entries({
  ADMIN_JWT: ['/state','/activity'], VOL_JWT: ['/pickups'], DONOR_JWT: ['/collection-points','/donations'],
  SHELTER_JWT: ['/shelters','/reconciliations'],
})) {
  const token = process.env[env];
  if (!token) { console.log('Skipped', env); continue; }
  for (const path of [...paths, '/notifications']) await check(path, 200, token);
  if (env !== 'ADMIN_JWT') await check('/state', 403, token);
}
