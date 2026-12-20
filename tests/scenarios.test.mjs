import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TEST_PORT = 8799;
const BASE_URL = `http://localhost:${TEST_PORT}/api`;
const TMP_STORE = path.join(os.tmpdir(), `blanket-run-test-${Date.now()}.json`);

let serverProc;

async function waitForServer(retries = 25) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(`${BASE_URL}/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Test API server failed to start');
}

async function req(endpoint, options = {}) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

test.before(async () => {
  serverProc = spawn(process.execPath, ['server/index.mjs'], {
    env: {
      ...process.env,
      API_PORT: String(TEST_PORT),
      STORE_PATH: TMP_STORE,
      ALLOW_TEST_FAULTS: 'true',
      AUTH_MODE: 'demo-header',
    },
    stdio: 'ignore',
  });
  await waitForServer();
});

test.after(() => {
  if (serverProc) serverProc.kill();
  if (fs.existsSync(TMP_STORE)) fs.unlinkSync(TMP_STORE);
});

test.beforeEach(async () => {
  const r = await req('/demo/reset', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'admin', 'X-Actor-Name': 'Test Admin' },
  });
  assert.equal(r.status, 200);
});

test('1. Two simultaneous volunteers claiming one open task', async () => {
  const [a, b] = await Promise.all([
    req('/pickups/tsk-04/claim', {
      method: 'POST',
      headers: { 'X-Actor-Role': 'volunteer', 'X-Actor-Name': 'Kabir Sharma' },
      body: JSON.stringify({ volunteerId: 'vol-01', volunteerName: 'Kabir Sharma', expectedVersion: 1 }),
    }),
    req('/pickups/tsk-04/claim', {
      method: 'POST',
      headers: { 'X-Actor-Role': 'volunteer', 'X-Actor-Name': 'Vikram Patel' },
      body: JSON.stringify({ volunteerId: 'vol-03', volunteerName: 'Vikram Patel', expectedVersion: 1 }),
    }),
  ]);

  const statuses = [a.status, b.status].sort((x, y) => x - y);
  assert.deepEqual(statuses, [200, 409]);
  const failed = a.status === 409 ? a : b;
  assert.equal(failed.data.code, 'TASK_ALREADY_CLAIMED');
});

test('2. Two simultaneous allocation attempts against insufficient stock', async () => {
  // cp-04 Westpark has only 10 available blankets in seed data.
  const [a, b] = await Promise.all([
    req('/allocations/approve', {
      method: 'POST',
      headers: { 'X-Actor-Role': 'admin', 'X-Actor-Name': 'Ops Admin' },
      body: JSON.stringify({
        shelterRequestId: 'req-01',
        collectionPointId: 'cp-04',
        itemType: 'blankets',
        quantity: 7,
      }),
    }),
    req('/allocations/approve', {
      method: 'POST',
      headers: { 'X-Actor-Role': 'admin', 'X-Actor-Name': 'Ops Admin' },
      body: JSON.stringify({
        shelterRequestId: 'req-03',
        collectionPointId: 'cp-04',
        itemType: 'blankets',
        quantity: 7,
      }),
    }),
  ]);

  const statuses = [a.status, b.status].sort((x, y) => x - y);
  assert.deepEqual(statuses, [201, 409]);
  const failed = a.status === 409 ? a : b;
  assert.equal(failed.data.code, 'INSUFFICIENT_STOCK');

  const invRes = await req('/inventory');
  const cp04Blankets = invRes.data.find((i) => i.collectionPointId === 'cp-04' && i.itemType === 'blankets');
  assert.equal(cp04Blankets.availableQuantity, 3);
  assert.ok(cp04Blankets.availableQuantity >= 0);
});

test('3. Shelter requirement changing from 15 to 8 creates reconciliation', async () => {
  const created = await req('/shelters', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'shelter', 'X-Actor-Name': 'Shelter Lead' },
    body: JSON.stringify({
      shelterName: 'Test Night Shelter',
      location: '10 Test Way',
      district: 'Central',
      blanketsNeeded: 15,
      jacketsNeeded: 0,
      urgency: 'high',
    }),
  });
  assert.equal(created.status, 201);
  const reqId = created.data.id;

  const alloc = await req('/allocations/approve', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'admin', 'X-Actor-Name': 'Ops Admin' },
    body: JSON.stringify({
      shelterRequestId: reqId,
      collectionPointId: 'cp-01',
      itemType: 'blankets',
      quantity: 15,
    }),
  });
  assert.equal(alloc.status, 201);

  const patch = await req(`/shelters/${reqId}`, {
    method: 'PATCH',
    headers: { 'X-Actor-Role': 'shelter', 'X-Actor-Name': 'Shelter Lead' },
    body: JSON.stringify({ blanketsNeeded: 8 }),
  });
  assert.equal(patch.status, 200);
  assert.equal(patch.data.shelterRequest.status, 'reconciliation_needed');
  assert.equal(patch.data.reconciliations.length, 1);
  assert.equal(patch.data.reconciliations[0].excessAllocation, 7);
  assert.equal(patch.data.reconciliations[0].uncommittedExcess, 7);
});

test('4. Requirement changing after pickup (in-transit task flagged without cancelling)', async () => {
  // req-01 has tsk-05 in status 'collected' (6 jackets). Set jacketsNeeded below allocated (10 -> 4).
  const patch = await req('/shelters/req-01', {
    method: 'PATCH',
    headers: { 'X-Actor-Role': 'shelter', 'X-Actor-Name': 'Devika Joshi' },
    body: JSON.stringify({ jacketsNeeded: 4 }),
  });
  assert.equal(patch.status, 200);
  const rec = patch.data.reconciliations.find((r) => r.itemType === 'jackets');
  assert.ok(rec);
  assert.ok(rec.affectedTaskIds.includes('tsk-05'));
  assert.equal(rec.completedQuantity, 4);

  const pickups = await req('/pickups');
  const tsk05 = pickups.data.find((t) => t.id === 'tsk-05');
  assert.equal(tsk05.status, 'collected');
});

test('5. Requirement changing after completed delivery preserves delivery history', async () => {
  // req-05 is fulfilled: 16 blankets delivered & allocated. Lower blanketsNeeded to 6.
  const patch = await req('/shelters/req-05', {
    method: 'PATCH',
    headers: { 'X-Actor-Role': 'shelter', 'X-Actor-Name': 'Ritika Sen' },
    body: JSON.stringify({ blanketsNeeded: 6 }),
  });
  assert.equal(patch.status, 200);
  assert.equal(patch.data.shelterRequest.blanketsDelivered, 16);
  const rec = patch.data.reconciliations[0];
  assert.equal(rec.completedQuantity, 16);
  assert.equal(rec.uncommittedExcess, 0);

  // Attempting to release completed deliveries must fail with 409.
  const rel = await req(`/reconciliations/${rec.id}/release`, {
    method: 'POST',
    headers: { 'X-Actor-Role': 'admin', 'X-Actor-Name': 'Ops Admin' },
  });
  assert.equal(rel.status, 409);
  assert.equal(rel.data.code, 'NO_UNCOMMITTED_EXCESS');

  // Reversing already-delivered task tsk-03 must fail with 409.
  const rev = await req('/pickups/tsk-03/deliver', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'volunteer', 'X-Actor-Name': 'Ananya Rao' },
  });
  assert.equal(rev.status, 409);
  assert.equal(rev.data.code, 'ALREADY_DELIVERED');
});

test('6. Failed transaction rolls back inventory and allocation cleanly', async () => {
  const beforeInv = (await req('/inventory')).data.find(
    (i) => i.collectionPointId === 'cp-01' && i.itemType === 'blankets'
  );
  const beforeReq = (await req('/shelters')).data.find((r) => r.id === 'req-01');

  const res = await req('/allocations/approve', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'admin', 'X-Actor-Name': 'Ops Admin' },
    body: JSON.stringify({
      shelterRequestId: 'req-01',
      collectionPointId: 'cp-01',
      itemType: 'blankets',
      quantity: 5,
      simulateFailure: true,
    }),
  });
  assert.equal(res.status, 500);
  assert.equal(res.data.code, 'TRANSACTION_ROLLED_BACK');

  const afterInv = (await req('/inventory')).data.find(
    (i) => i.collectionPointId === 'cp-01' && i.itemType === 'blankets'
  );
  const afterReq = (await req('/shelters')).data.find((r) => r.id === 'req-01');
  assert.equal(afterInv.availableQuantity, beforeInv.availableQuantity);
  assert.equal(afterInv.reservedQuantity, beforeInv.reservedQuantity);
  assert.equal(afterReq.blanketsAllocated, beforeReq.blanketsAllocated);
});

test('7. Duplicate API request with same Idempotency-Key applies once', async () => {
  const beforeInv = (await req('/inventory')).data.find(
    (i) => i.collectionPointId === 'cp-01' && i.itemType === 'blankets'
  );
  const beforeCount = (await req('/donations')).data.length;

  const key = `idem-don-${Date.now()}`;
  const body = JSON.stringify({
    donorName: 'Idem Tester',
    collectionPointId: 'cp-01',
    itemType: 'blankets',
    quantity: 10,
  });

  const first = await req('/donations', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'donor', 'Idempotency-Key': key },
    body,
  });
  const second = await req('/donations', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'donor', 'Idempotency-Key': key },
    body,
  });

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal(second.headers.get('x-idempotent-replay'), 'true');
  assert.equal(first.data.donation.id, second.data.donation.id);

  const afterInv = (await req('/inventory')).data.find(
    (i) => i.collectionPointId === 'cp-01' && i.itemType === 'blankets'
  );
  const afterCount = (await req('/donations')).data.length;
  assert.equal(afterInv.availableQuantity, beforeInv.availableQuantity + 10);
  assert.equal(afterCount, beforeCount + 1);
});

test('8. Unauthorized role attempting admin operations is rejected (403/401)', async () => {
  const volApprove = await req('/allocations/approve', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'volunteer', 'X-Actor-Name': 'Kabir Sharma' },
    body: JSON.stringify({
      shelterRequestId: 'req-01',
      collectionPointId: 'cp-01',
      itemType: 'blankets',
      quantity: 5,
    }),
  });
  assert.equal(volApprove.status, 403);
  assert.equal(volApprove.data.code, 'FORBIDDEN_ROLE');

  const donorAdjust = await req('/inventory/adjust', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'donor', 'X-Actor-Name': 'Aarav Mehta' },
    body: JSON.stringify({ inventoryId: 'inv-01', delta: -5 }),
  });
  assert.equal(donorAdjust.status, 403);

  const shelterReset = await req('/demo/reset', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'shelter', 'X-Actor-Name': 'Harish Verma' },
  });
  assert.equal(shelterReset.status, 403);

  const badRole = await req('/inventory/adjust', {
    method: 'POST',
    headers: { 'X-Actor-Role': 'hacker' },
    body: JSON.stringify({ inventoryId: 'inv-01', delta: 100 }),
  });
  assert.equal(badRole.status, 401);
});
