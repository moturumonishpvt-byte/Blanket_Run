import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createSeedData } from './seed-data.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = process.env.STORE_PATH || path.join(DATA_DIR, 'store.json');
const PORT = Number(process.env.API_PORT || 8787);
const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const AUTH_MODE = process.env.AUTH_MODE || 'demo-header'; // 'demo-header' | 'strict-bearer'
const STRICT_ROLES = new Set(['admin', 'donor', 'shelter', 'volunteer']);

function ensureStore() {
  const dir = path.dirname(STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const seed = createSeedData();
    seed.idempotencyKeys = {};
    fs.writeFileSync(STORE_PATH, JSON.stringify(seed, null, 2), 'utf8');
  }
}

function readStore() {
  ensureStore();
  const data = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
  if (!data.idempotencyKeys) data.idempotencyKeys = {};
  return data;
}

function writeStore(data) {
  ensureStore();
  const tmpPath = `${STORE_PATH}.${process.pid}.${crypto.randomBytes(2).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// In-process mutex so concurrent HTTP requests execute atomically in sequence
// without lost updates on the JSON backing store.
let lockChain = Promise.resolve();
function withStoreLock(fn) {
  const run = lockChain.then(fn, fn);
  lockChain = run.catch(() => {});
  return run;
}

function makeId(prefix) {
  return `${prefix}-${crypto.randomBytes(3).toString('hex')}`;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function logActivity(store, entry) {
  store.activityLog.unshift({
    id: makeId('act'),
    timestamp: new Date().toISOString(),
    isDemo: true,
    metadata: {},
    ...entry,
  });
}

function pushNotification(store, note) {
  store.notifications.unshift({
    id: makeId('ntf'),
    read: false,
    timestamp: new Date().toISOString(),
    isDemo: true,
    ...note,
  });
}

function resolveActor(req, body = {}) {
  if (AUTH_MODE === 'strict-bearer') {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) {
      return { authenticated: false, role: null, name: null };
    }
    // Demo placeholder: real production uses AWS API Gateway Cognito JWT Authorizer.
    return { authenticated: false, role: null, name: null };
  }
  const headerRole = String(req.headers['x-actor-role'] || '').toLowerCase().trim();
  const headerName = String(req.headers['x-actor-name'] || '').trim();
  const role = STRICT_ROLES.has(headerRole) ? headerRole : 'admin';
  const explicitUnauthorized = Boolean(headerRole) && !STRICT_ROLES.has(headerRole);
  return {
    authenticated: !explicitUnauthorized,
    role: explicitUnauthorized ? 'anonymous' : role,
    name: headerName || body.actorName || (role === 'admin' ? 'Ops Admin' : 'Demo User'),
    headerProvided: Boolean(headerRole),
  };
}

function requireRole(actor, allowedRoles) {
  if (!actor.authenticated || !actor.role) {
    return { status: 401, error: 'Authentication required.' };
  }
  if (!allowedRoles.includes(actor.role)) {
    return {
      status: 403,
      code: 'FORBIDDEN_ROLE',
      error: `Forbidden: role "${actor.role}" is not authorized for this operation. Required: ${allowedRoles.join(', ')}.`,
    };
  }
  return null;
}

function checkIdempotency(store, key) {
  if (!key) return null;
  const cached = store.idempotencyKeys[key];
  if (!cached) return null;
  return { status: cached.status, payload: cached.payload, replayed: true };
}

function saveIdempotency(store, key, status, payload) {
  if (!key) return;
  store.idempotencyKeys[key] = {
    status,
    payload,
    createdAt: new Date().toISOString(),
  };
}

function recalcRequestStatus(reqItem, store) {
  const pendingRec = store.reconciliations.some(
    (r) => r.shelterRequestId === reqItem.id && r.status === 'pending'
  );
  if (pendingRec) {
    reqItem.status = 'reconciliation_needed';
    return;
  }
  const totalNeeded = reqItem.blanketsNeeded + reqItem.jacketsNeeded;
  const totalDelivered = reqItem.blanketsDelivered + reqItem.jacketsDelivered;
  const totalAllocated = reqItem.blanketsAllocated + reqItem.jacketsAllocated;

  if (totalDelivered >= totalNeeded && totalNeeded > 0) {
    reqItem.status = 'fulfilled';
  } else if (totalAllocated >= totalNeeded && totalNeeded > 0) {
    reqItem.status = 'allocated';
  } else if (totalAllocated > 0) {
    reqItem.status = 'partially_allocated';
  } else {
    reqItem.status = 'open';
  }
}

function computeOverview(store) {
  const availableBlankets = store.inventory
    .filter((i) => i.itemType === 'blankets')
    .reduce((sum, i) => sum + i.availableQuantity, 0);
  const reservedBlankets = store.inventory
    .filter((i) => i.itemType === 'blankets')
    .reduce((sum, i) => sum + i.reservedQuantity, 0);
  const deliveredBlankets = store.inventory
    .filter((i) => i.itemType === 'blankets')
    .reduce((sum, i) => sum + i.deliveredQuantity, 0);

  const availableJackets = store.inventory
    .filter((i) => i.itemType === 'jackets')
    .reduce((sum, i) => sum + i.availableQuantity, 0);
  const reservedJackets = store.inventory
    .filter((i) => i.itemType === 'jackets')
    .reduce((sum, i) => sum + i.reservedQuantity, 0);
  const deliveredJackets = store.inventory
    .filter((i) => i.itemType === 'jackets')
    .reduce((sum, i) => sum + i.deliveredQuantity, 0);

  const activeShelterRequests = store.shelterRequests.filter(
    (r) => r.status !== 'fulfilled'
  ).length;
  const activePickupTasks = store.pickupTasks.filter(
    (t) => t.status === 'open' || t.status === 'claimed' || t.status === 'collected'
  ).length;

  const pendingAllocations = store.allocations.filter((a) => a.status === 'proposed');
  const pendingReconciliations = store.reconciliations.filter((r) => r.status === 'pending');

  const inventoryByPoint = store.collectionPoints.map((cp) => {
    const blanks = store.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === 'blankets'
    );
    const jacks = store.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === 'jackets'
    );
    return {
      collectionPointId: cp.id,
      name: cp.name,
      shortName: cp.name.split(' ')[0],
      district: cp.district,
      blanketsAvailable: blanks?.availableQuantity || 0,
      blanketsReserved: blanks?.reservedQuantity || 0,
      jacketsAvailable: jacks?.availableQuantity || 0,
      jacketsReserved: jacks?.reservedQuantity || 0,
      availableTotal: (blanks?.availableQuantity || 0) + (jacks?.availableQuantity || 0),
      reservedTotal: (blanks?.reservedQuantity || 0) + (jacks?.reservedQuantity || 0),
    };
  });

  const demandByShelter = store.shelterRequests
    .filter((r) => r.status !== 'fulfilled')
    .map((r) => ({
      id: r.id,
      name: r.shelterName,
      shortName: r.shelterName.split(' ')[0],
      urgency: r.urgency,
      blanketsRemaining: Math.max(0, r.blanketsNeeded - r.blanketsAllocated),
      jacketsRemaining: Math.max(0, r.jacketsNeeded - r.jacketsAllocated),
      delivered: r.blanketsDelivered + r.jacketsDelivered,
      allocated: r.blanketsAllocated + r.jacketsAllocated,
      needed: r.blanketsNeeded + r.jacketsNeeded,
    }));

  return {
    kpis: {
      availableBlankets,
      reservedBlankets,
      deliveredBlankets,
      availableJackets,
      reservedJackets,
      deliveredJackets,
      activeShelterRequests,
      activePickupTasks,
      pendingApprovalsCount: pendingAllocations.length,
      reconciliationAlertsCount: pendingReconciliations.length,
      completedDeliveriesCount: store.pickupTasks.filter((t) => t.status === 'delivered').length,
      totalDeliveredUnits: deliveredBlankets + deliveredJackets,
    },
    inventoryByPoint,
    demandByShelter,
    pendingAllocations,
    pendingReconciliations,
    recentActivity: store.activityLog.slice(0, 8),
    recentPickups: store.pickupTasks.slice(0, 6),
  };
}

function getCorsOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return ALLOWED_ORIGINS[0] || 'http://localhost:5173';
  if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) return origin;
  return ALLOWED_ORIGINS[0] || 'http://localhost:5173';
}

function sendJson(req, res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': getCorsOrigin(req),
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type,Authorization,X-Actor-Role,X-Actor-Name,Idempotency-Key,X-Idempotency-Key',
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 256 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(new Error('JSON body must be an object'));
        }
        resolve(parsed);
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function buildRecommendations(store, requestId) {
  const reqItem = store.shelterRequests.find((r) => r.id === requestId);
  if (!reqItem) return null;

  const itemTypes = ['blankets', 'jackets'];
  const recommendations = [];

  for (const itemType of itemTypes) {
    const needed = itemType === 'blankets' ? reqItem.blanketsNeeded : reqItem.jacketsNeeded;
    const allocated = itemType === 'blankets' ? reqItem.blanketsAllocated : reqItem.jacketsAllocated;
    const gap = Math.max(0, needed - allocated);

    const candidates = store.collectionPoints
      .map((cp) => {
        const inv = store.inventory.find(
          (i) => i.collectionPointId === cp.id && i.itemType === itemType
        );
        const available = inv?.availableQuantity || 0;
        const distanceKm = Math.max(0.6, haversineKm(reqItem.lat, reqItem.lng, cp.lat, cp.lng));
        const sameDistrict = cp.district === reqItem.district;
        const suggestedQty = Math.min(gap, available);
        const score = Math.max(
          40,
          Math.min(
            99,
            Math.round(100 - distanceKm * 6 + (sameDistrict ? 8 : 0) + (available >= gap ? 6 : -8))
          )
        );
        const reasonParts = [];
        reasonParts.push(`${distanceKm.toFixed(1)} km away`);
        if (sameDistrict) reasonParts.push('same-district dispatch');
        reasonParts.push(`${available} ${itemType} available`);
        if (gap > 0 && available >= gap) {
          reasonParts.push('can fulfill entire remaining need in one pickup');
        } else if (available > 0) {
          reasonParts.push('partial fulfillment recommended');
        }

        return {
          collectionPointId: cp.id,
          collectionPointName: cp.name,
          district: cp.district,
          address: cp.address,
          openHours: cp.openHours,
          itemType,
          availableQuantity: available,
          reservedQuantity: inv?.reservedQuantity || 0,
          distanceKm,
          sameDistrict,
          matchScore: available > 0 ? score : 0,
          recommendedQuantity: suggestedQty,
          matchReason: reasonParts.join(' · '),
        };
      })
      .sort((a, b) => b.matchScore - a.matchScore || a.distanceKm - b.distanceKm);

    recommendations.push({
      itemType,
      needed,
      allocated,
      remainingNeed: gap,
      candidates,
    });
  }

  return {
    shelterRequest: reqItem,
    recommendations,
    note: 'Recommendations are decision-support only. An operations admin must approve every allocation before stock is reserved.',
  };
}

function getIdempotencyKey(req) {
  const k = req.headers['idempotency-key'] || req.headers['x-idempotency-key'];
  return typeof k === 'string' && k.trim() ? k.trim() : null;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': getCorsOrigin(req),
      Vary: 'Origin',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
      'Access-Control-Allow-Headers':
        'Content-Type,Authorization,X-Actor-Role,X-Actor-Name,Idempotency-Key,X-Idempotency-Key',
    });
    return res.end();
  }

  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname;

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(req, res, 200, {
        ok: true,
        service: 'blanket-run-api',
        mode: 'local-json-store',
        authMode: AUTH_MODE,
      });
    }

    if (pathname === '/api/state' && req.method === 'GET') {
      const store = readStore();
      const { idempotencyKeys, ...publicStore } = store;
      return sendJson(req, res, 200, { ...publicStore, overview: computeOverview(store) });
    }

    if (pathname === '/api/overview' && req.method === 'GET') {
      const store = readStore();
      return sendJson(req, res, 200, computeOverview(store));
    }

    if (pathname === '/api/collection-points' && req.method === 'GET') {
      const store = readStore();
      const enriched = store.collectionPoints.map((cp) => {
        const items = store.inventory.filter((i) => i.collectionPointId === cp.id);
        return {
          ...cp,
          totalAvailable: items.reduce((s, i) => s + i.availableQuantity, 0),
          totalReserved: items.reduce((s, i) => s + i.reservedQuantity, 0),
          totalDelivered: items.reduce((s, i) => s + i.deliveredQuantity, 0),
        };
      });
      return sendJson(req, res, 200, enriched);
    }

    if (pathname === '/api/collection-points' && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const name = String(body.name || '').trim();
      const address = String(body.address || '').trim();
      const district = String(body.district || '').trim();
      if (!name || !address || !district) {
        return sendJson(req, res, 400, { error: 'Name, address, and district are required.' });
      }
      const idemKey = getIdempotencyKey(req);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const replay = checkIdempotency(store, idemKey);
        if (replay) return replay;

        const cp = {
          id: makeId('cp'),
          name,
          address,
          district,
          lat: Number(body.lat) || 28.63,
          lng: Number(body.lng) || 77.22,
          contactName: String(body.contactName || 'Site Coordinator').trim(),
          contactPhone: String(body.contactPhone || 'Not provided').trim(),
          openHours: String(body.openHours || '09:00 – 18:00').trim(),
          capacity: Math.max(20, Number(body.capacity) || 150),
          status: 'active',
          isDemo: true,
        };
        store.collectionPoints.push(cp);
        for (const itemType of ['blankets', 'jackets']) {
          store.inventory.push({
            id: makeId('inv'),
            collectionPointId: cp.id,
            collectionPointName: cp.name,
            itemType,
            totalQuantity: 0,
            availableQuantity: 0,
            reservedQuantity: 0,
            deliveredQuantity: 0,
            unit: 'units',
            lastUpdated: new Date().toISOString(),
            version: 1,
            isDemo: true,
          });
        }
        logActivity(store, {
          actor: actor.name,
          actorRole: actor.role,
          action: 'Collection point added',
          category: 'system',
          entityType: 'collection_point',
          entityId: cp.id,
          summary: `Added new collection point "${cp.name}" in ${cp.district} district.`,
        });
        saveIdempotency(store, idemKey, 201, cp);
        writeStore(store);
        return { status: 201, payload: cp };
      });
      return sendJson(req, res, result.status, result.payload, result.replayed ? { 'X-Idempotent-Replay': 'true' } : {});
    }

    if (pathname === '/api/inventory' && req.method === 'GET') {
      const store = readStore();
      return sendJson(req, res, 200, store.inventory);
    }

    if (pathname === '/api/inventory/adjust' && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const { inventoryId, delta, reason, expectedVersion } = body;
      const qtyDelta = Number(delta);
      if (!inventoryId || !Number.isFinite(qtyDelta) || qtyDelta === 0) {
        return sendJson(req, res, 400, { error: 'Valid inventoryId and non-zero delta are required.' });
      }
      const idemKey = getIdempotencyKey(req);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const replay = checkIdempotency(store, idemKey);
        if (replay) return replay;

        const inv = store.inventory.find((i) => i.id === inventoryId);
        if (!inv) return { status: 404, payload: { error: 'Inventory record not found.' } };

        if (expectedVersion !== undefined && expectedVersion !== inv.version) {
          return {
            status: 409,
            payload: { error: 'Version conflict: inventory was updated concurrently.', code: 'VERSION_CONFLICT' },
          };
        }

        const nextAvailable = inv.availableQuantity + Math.trunc(qtyDelta);
        if (nextAvailable < 0) {
          return {
            status: 409,
            payload: {
              code: 'INSUFFICIENT_STOCK',
              error: `Cannot reduce available stock below 0 (currently ${inv.availableQuantity}). Reserved units (${inv.reservedQuantity}) must be released via Reconciliation first.`,
            },
          };
        }
        inv.availableQuantity = nextAvailable;
        inv.totalQuantity = inv.availableQuantity + inv.reservedQuantity;
        inv.lastUpdated = new Date().toISOString();
        inv.version += 1;

        logActivity(store, {
          actor: actor.name,
          actorRole: actor.role,
          action: qtyDelta > 0 ? 'Inventory incremented' : 'Inventory adjusted down',
          category: 'inventory',
          entityType: 'inventory',
          entityId: inv.id,
          summary: `${qtyDelta > 0 ? '+' : ''}${Math.trunc(qtyDelta)} ${inv.itemType} at ${inv.collectionPointName}. ${String(reason || 'Manual count update.').trim()}`,
          metadata: { delta: Math.trunc(qtyDelta), availableAfter: inv.availableQuantity },
        });
        saveIdempotency(store, idemKey, 200, inv);
        writeStore(store);
        return { status: 200, payload: inv };
      });
      return sendJson(req, res, result.status, result.payload, result.replayed ? { 'X-Idempotent-Replay': 'true' } : {});
    }

    if (pathname === '/api/donations' && req.method === 'GET') {
      const store = readStore();
      return sendJson(req, res, 200, store.donations);
    }

    if (pathname === '/api/donations' && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin', 'donor']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const quantity = Math.floor(Number(body.quantity));
      if (!body.donorName || !body.collectionPointId || !['blankets', 'jackets'].includes(body.itemType) || !Number.isFinite(quantity) || quantity <= 0) {
        return sendJson(req, res, 400, {
          error: 'Donor name, collection point, valid item type (blankets|jackets), and positive quantity are required.',
        });
      }
      const idemKey = getIdempotencyKey(req);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const replay = checkIdempotency(store, idemKey);
        if (replay) return replay;

        const cp = store.collectionPoints.find((c) => c.id === body.collectionPointId);
        if (!cp) return { status: 404, payload: { error: 'Collection point not found.' } };

        let inv = store.inventory.find(
          (i) => i.collectionPointId === cp.id && i.itemType === body.itemType
        );
        if (!inv) {
          inv = {
            id: makeId('inv'),
            collectionPointId: cp.id,
            collectionPointName: cp.name,
            itemType: body.itemType,
            totalQuantity: 0,
            availableQuantity: 0,
            reservedQuantity: 0,
            deliveredQuantity: 0,
            unit: 'units',
            lastUpdated: new Date().toISOString(),
            version: 1,
            isDemo: true,
          };
          store.inventory.push(inv);
        }

        inv.availableQuantity += quantity;
        inv.totalQuantity = inv.availableQuantity + inv.reservedQuantity;
        inv.lastUpdated = new Date().toISOString();
        inv.version += 1;

        const donation = {
          id: makeId('don'),
          donorName: String(body.donorName).trim(),
          donorOrg: String(body.donorOrg || 'Individual Donor (DEMO)').trim(),
          collectionPointId: cp.id,
          collectionPointName: cp.name,
          itemType: body.itemType,
          quantity,
          allocatedQuantity: 0,
          deliveredQuantity: 0,
          status: 'registered',
          notes: String(body.notes || '').trim(),
          createdAt: new Date().toISOString(),
          isDemo: true,
        };
        store.donations.unshift(donation);

        logActivity(store, {
          actor: donation.donorName,
          actorRole: actor.role,
          action: 'Donation registered',
          category: 'donation',
          entityType: 'donation',
          entityId: donation.id,
          summary: `Registered ${quantity} ${donation.itemType} at ${cp.name}. Inventory updated to ${inv.availableQuantity} available.`,
          metadata: { quantity, itemType: donation.itemType, collectionPointId: cp.id },
        });

        const payload = { donation, inventory: inv };
        saveIdempotency(store, idemKey, 201, payload);
        writeStore(store);
        return { status: 201, payload };
      });
      return sendJson(req, res, result.status, result.payload, result.replayed ? { 'X-Idempotent-Replay': 'true' } : {});
    }

    if (pathname === '/api/shelters' && req.method === 'GET') {
      const store = readStore();
      return sendJson(req, res, 200, store.shelterRequests);
    }

    if (pathname === '/api/shelters' && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin', 'shelter']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const blanketsNeeded = Math.max(0, Math.floor(Number(body.blanketsNeeded) || 0));
      const jacketsNeeded = Math.max(0, Math.floor(Number(body.jacketsNeeded) || 0));
      if (!body.shelterName || !body.location || blanketsNeeded + jacketsNeeded <= 0) {
        return sendJson(req, res, 400, {
          error: 'Shelter name, location, and at least one needed item are required.',
        });
      }
      const idemKey = getIdempotencyKey(req);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const replay = checkIdempotency(store, idemKey);
        if (replay) return replay;

        const request = {
          id: makeId('req'),
          shelterName: String(body.shelterName).trim(),
          location: String(body.location).trim(),
          district: String(body.district || 'Central').trim(),
          contactName: String(body.contactName || actor.name).trim(),
          lat: Number(body.lat) || 28.634,
          lng: Number(body.lng) || 77.218,
          blanketsNeeded,
          jacketsNeeded,
          blanketsAllocated: 0,
          jacketsAllocated: 0,
          blanketsDelivered: 0,
          jacketsDelivered: 0,
          originalBlanketsNeeded: blanketsNeeded,
          originalJacketsNeeded: jacketsNeeded,
          urgency: ['critical', 'high', 'medium', 'low'].includes(body.urgency)
            ? body.urgency
            : 'high',
          status: 'open',
          notes: String(body.notes || '').trim(),
          version: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          isDemo: true,
        };
        store.shelterRequests.unshift(request);
        logActivity(store, {
          actor: request.contactName,
          actorRole: actor.role,
          action: 'Shelter request created',
          category: 'request',
          entityType: 'shelter_request',
          entityId: request.id,
          summary: `${request.shelterName} requested ${blanketsNeeded} blankets and ${jacketsNeeded} jackets (${request.urgency}).`,
        });
        pushNotification(store, {
          recipientRole: 'admin',
          recipientName: 'Ops Admin',
          title: `New ${request.urgency} shelter request`,
          message: `${request.shelterName} needs ${blanketsNeeded} blankets and ${jacketsNeeded} jackets.`,
        });
        saveIdempotency(store, idemKey, 201, request);
        writeStore(store);
        return { status: 201, payload: request };
      });
      return sendJson(req, res, result.status, result.payload, result.replayed ? { 'X-Idempotent-Replay': 'true' } : {});
    }

    const shelterPatchMatch = pathname.match(/^\/api\/shelters\/([^/]+)$/);
    if (shelterPatchMatch && req.method === 'PATCH') {
      const id = shelterPatchMatch[1];
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin', 'shelter']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const item = store.shelterRequests.find((r) => r.id === id);
        if (!item) return { status: 404, payload: { error: 'Shelter request not found.' } };

        const prevBlankets = item.blanketsNeeded;
        const prevJackets = item.jacketsNeeded;
        const nextBlankets =
          body.blanketsNeeded !== undefined
            ? Math.max(0, Math.floor(Number(body.blanketsNeeded)))
            : prevBlankets;
        const nextJackets =
          body.jacketsNeeded !== undefined
            ? Math.max(0, Math.floor(Number(body.jacketsNeeded)))
            : prevJackets;

        item.blanketsNeeded = nextBlankets;
        item.jacketsNeeded = nextJackets;
        if (body.urgency && ['critical', 'high', 'medium', 'low'].includes(body.urgency)) {
          item.urgency = body.urgency;
        }
        if (body.notes !== undefined) item.notes = String(body.notes).trim();
        item.updatedAt = new Date().toISOString();
        item.version += 1;

        const createdReconciliations = [];
        for (const [itemType, prevNeed, nextNeed, allocated, delivered] of [
          ['blankets', prevBlankets, nextBlankets, item.blanketsAllocated, item.blanketsDelivered],
          ['jackets', prevJackets, nextJackets, item.jacketsAllocated, item.jacketsDelivered],
        ]) {
          // Flag whenever updated need drops below existing allocation OR delivered count.
          if (nextNeed < allocated) {
            const excess = allocated - nextNeed;
            const uncommittedExcess = Math.max(0, allocated - Math.max(nextNeed, delivered));
            const affectedTasks = store.pickupTasks
              .filter(
                (t) =>
                  t.shelterRequestId === item.id &&
                  t.itemType === itemType &&
                  t.status !== 'delivered' &&
                  t.status !== 'cancelled'
              )
              .map((t) => t.id);

            const existingRec = store.reconciliations.find(
              (r) =>
                r.shelterRequestId === item.id &&
                r.itemType === itemType &&
                r.status === 'pending'
            );
            if (existingRec) {
              existingRec.updatedRequirement = nextNeed;
              existingRec.existingAllocation = allocated;
              existingRec.completedQuantity = delivered;
              existingRec.remainingNeeded = Math.max(0, nextNeed - delivered);
              existingRec.excessAllocation = excess;
              existingRec.uncommittedExcess = uncommittedExcess;
              existingRec.affectedTaskIds = affectedTasks;
              createdReconciliations.push(existingRec);
            } else {
              const rec = {
                id: makeId('rec'),
                shelterRequestId: item.id,
                shelterName: item.shelterName,
                itemType,
                originalRequirement: prevNeed,
                updatedRequirement: nextNeed,
                existingAllocation: allocated,
                completedQuantity: delivered,
                remainingNeeded: Math.max(0, nextNeed - delivered),
                excessAllocation: excess,
                uncommittedExcess,
                affectedTaskIds: affectedTasks,
                status: 'pending',
                resolutionNotes: '',
                resolvedAt: null,
                resolvedBy: null,
                createdAt: new Date().toISOString(),
                isDemo: true,
              };
              store.reconciliations.unshift(rec);
              createdReconciliations.push(rec);
            }

            pushNotification(store, {
              recipientRole: 'admin',
              recipientName: 'Ops Admin',
              title: 'Requirement change reconciliation needed',
              message: `${item.shelterName} updated ${itemType} need (${prevNeed} → ${nextNeed}). ${excess} allocated units require review (${delivered} already delivered and preserved).`,
            });
          }
        }

        recalcRequestStatus(item, store);

        logActivity(store, {
          actor: actor.name,
          actorRole: actor.role,
          action:
            createdReconciliations.length > 0
              ? 'Shelter requirement changed'
              : 'Shelter request updated',
          category: createdReconciliations.length > 0 ? 'reconciliation' : 'request',
          entityType: 'shelter_request',
          entityId: item.id,
          summary: `${item.shelterName} updated requirements: blankets ${prevBlankets}→${nextBlankets}, jackets ${prevJackets}→${nextJackets}.${
            createdReconciliations.length > 0 ? ' Flagged for excess allocation reconciliation (completed deliveries preserved).' : ''
          }`,
        });

        writeStore(store);
        return { status: 200, payload: { shelterRequest: item, reconciliations: createdReconciliations } };
      });
      return sendJson(req, res, result.status, result.payload);
    }

    if (pathname === '/api/allocations' && req.method === 'GET') {
      const store = readStore();
      return sendJson(req, res, 200, store.allocations);
    }

    const recMatch = pathname.match(/^\/api\/allocations\/recommendations\/([^/]+)$/);
    if (recMatch && req.method === 'GET') {
      const store = readStore();
      const result = buildRecommendations(store, recMatch[1]);
      if (!result) return sendJson(req, res, 404, { error: 'Shelter request not found.' });
      return sendJson(req, res, 200, result);
    }

    if (pathname === '/api/allocations/approve' && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const {
        shelterRequestId,
        collectionPointId,
        itemType,
        quantity,
        proposalId,
        matchReason,
        distanceKm,
        matchScore,
        simulateFailure,
      } = body;
      const qty = Math.floor(Number(quantity));
      if (!shelterRequestId || !collectionPointId || !['blankets', 'jackets'].includes(itemType) || !Number.isFinite(qty) || qty <= 0) {
        return sendJson(req, res, 400, { error: 'Missing or invalid allocation details.' });
      }
      const idemKey = getIdempotencyKey(req);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const replay = checkIdempotency(store, idemKey);
        if (replay) return replay;

        const reqItem = store.shelterRequests.find((r) => r.id === shelterRequestId);
        const cp = store.collectionPoints.find((c) => c.id === collectionPointId);
        const inv = store.inventory.find(
          (i) => i.collectionPointId === collectionPointId && i.itemType === itemType
        );
        if (!reqItem || !cp || !inv) {
          return { status: 404, payload: { error: 'Request, collection point, or inventory record not found.' } };
        }
        if (inv.availableQuantity < qty) {
          return {
            status: 409,
            payload: {
              code: 'INSUFFICIENT_STOCK',
              error: `Insufficient available ${itemType} at ${cp.name}. Requested ${qty}, only ${inv.availableQuantity} available.`,
            },
          };
        }

        // Snapshot before mutation so any error rolls back cleanly.
        const rollbackSnapshot = JSON.stringify(store);
        try {
          inv.availableQuantity -= qty;
          inv.reservedQuantity += qty;
          inv.totalQuantity = inv.availableQuantity + inv.reservedQuantity;
          inv.lastUpdated = new Date().toISOString();
          inv.version += 1;

          if (itemType === 'blankets') reqItem.blanketsAllocated += qty;
          if (itemType === 'jackets') reqItem.jacketsAllocated += qty;
          reqItem.updatedAt = new Date().toISOString();
          recalcRequestStatus(reqItem, store);

          if (simulateFailure && process.env.ALLOW_TEST_FAULTS === 'true') {
            throw new Error('Simulated transaction failure during allocation commit');
          }

          let allocation;
          if (proposalId) {
            allocation = store.allocations.find((a) => a.id === proposalId);
          }
          if (allocation) {
            allocation.status = 'approved';
            allocation.quantity = qty;
            allocation.approvedBy = actor.name;
            allocation.approvedAt = new Date().toISOString();
          } else {
            allocation = {
              id: makeId('alc'),
              shelterRequestId: reqItem.id,
              shelterName: reqItem.shelterName,
              collectionPointId: cp.id,
              collectionPointName: cp.name,
              itemType,
              quantity: qty,
              status: 'approved',
              distanceKm: distanceKm || haversineKm(reqItem.lat, reqItem.lng, cp.lat, cp.lng),
              matchScore: matchScore || 92,
              matchReason:
                matchReason || `Admin-approved match from ${cp.name} based on proximity and stock availability.`,
              approvedBy: actor.name,
              approvedAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              isDemo: true,
            };
            store.allocations.unshift(allocation);
          }

          const task = {
            id: makeId('tsk'),
            allocationId: allocation.id,
            collectionPointId: cp.id,
            collectionPointName: cp.name,
            shelterRequestId: reqItem.id,
            shelterName: reqItem.shelterName,
            itemType,
            quantity: qty,
            deliveredQuantity: 0,
            status: 'open',
            claimedById: null,
            claimedByName: null,
            claimedAt: null,
            collectedAt: null,
            deliveredAt: null,
            scheduledWindow: 'Ready for volunteer pickup',
            notes: `Pick up from ${cp.address}. Contact: ${cp.contactName}.`,
            version: 1,
            createdAt: new Date().toISOString(),
            isDemo: true,
          };
          store.pickupTasks.unshift(task);

          let rem = qty;
          for (const d of store.donations) {
            if (rem <= 0) break;
            if (d.collectionPointId === cp.id && d.itemType === itemType) {
              const unalloc = d.quantity - d.allocatedQuantity;
              if (unalloc > 0) {
                const add = Math.min(unalloc, rem);
                d.allocatedQuantity += add;
                d.status = d.allocatedQuantity >= d.quantity ? 'allocated' : 'partially_allocated';
                rem -= add;
              }
            }
          }

          logActivity(store, {
            actor: actor.name,
            actorRole: actor.role,
            action: 'Inventory reserved',
            category: 'allocation',
            entityType: 'allocation',
            entityId: allocation.id,
            summary: `Approved ${qty} ${itemType} from ${cp.name} to ${reqItem.shelterName}. Pickup task ${task.id} dispatched.`,
            metadata: { qty, itemType, taskId: task.id },
          });

          const payload = { allocation, task, inventory: inv, shelterRequest: reqItem };
          saveIdempotency(store, idemKey, 201, payload);
          writeStore(store);
          return { status: 201, payload };
        } catch (txErr) {
          // Ensure rollback snapshot is intact and nothing partial is written to disk.
          writeStore(JSON.parse(rollbackSnapshot));
          return {
            status: 500,
            payload: {
              code: 'TRANSACTION_ROLLED_BACK',
              error: `Transaction rolled back: ${txErr.message}`,
            },
          };
        }
      });
      return sendJson(req, res, result.status, result.payload, result.replayed ? { 'X-Idempotent-Replay': 'true' } : {});
    }

    const rejectMatch = pathname.match(/^\/api\/allocations\/([^/]+)\/reject$/);
    if (rejectMatch && req.method === 'POST') {
      const actor = resolveActor(req);
      const authErr = requireRole(actor, ['admin']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const allocation = store.allocations.find((a) => a.id === rejectMatch[1]);
        if (!allocation) return { status: 404, payload: { error: 'Allocation not found.' } };
        if (allocation.status !== 'proposed') {
          return {
            status: 409,
            payload: { error: `Only proposed allocations can be dismissed (current status: ${allocation.status}).` },
          };
        }
        allocation.status = 'released';
        logActivity(store, {
          actor: actor.name,
          actorRole: actor.role,
          action: 'Allocation proposal dismissed',
          category: 'allocation',
          entityType: 'allocation',
          entityId: allocation.id,
          summary: `Dismissed proposed allocation of ${allocation.quantity} ${allocation.itemType} for ${allocation.shelterName}.`,
        });
        writeStore(store);
        return { status: 200, payload: allocation };
      });
      return sendJson(req, res, result.status, result.payload);
    }

    if (pathname === '/api/pickups' && req.method === 'GET') {
      const store = readStore();
      return sendJson(req, res, 200, store.pickupTasks);
    }

    const claimMatch = pathname.match(/^\/api\/pickups\/([^/]+)\/claim$/);
    if (claimMatch && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin', 'volunteer']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);
      const idemKey = getIdempotencyKey(req);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const replay = checkIdempotency(store, idemKey);
        if (replay) return replay;

        const task = store.pickupTasks.find((t) => t.id === claimMatch[1]);
        if (!task) return { status: 404, payload: { error: 'Pickup task not found.' } };

        if (task.status !== 'open') {
          return {
            status: 409,
            payload: {
              error: `Conflict: This pickup task has already been claimed by ${task.claimedByName || 'another volunteer'} (status: ${task.status}).`,
              code: 'TASK_ALREADY_CLAIMED',
              claimedByName: task.claimedByName,
              status: task.status,
            },
          };
        }
        if (body.expectedVersion !== undefined && body.expectedVersion !== task.version) {
          return {
            status: 409,
            payload: {
              error: 'Conflict: This pickup task was updated by someone else. Please refresh and try again.',
              code: 'VERSION_CONFLICT',
            },
          };
        }

        const volunteerName = String(body.volunteerName || actor.name || 'Volunteer').trim();
        const volunteerId = body.volunteerId || 'vol-01';
        task.status = 'claimed';
        task.claimedById = volunteerId;
        task.claimedByName = volunteerName;
        task.claimedAt = new Date().toISOString();
        task.version += 1;

        const vol = store.volunteers.find((v) => v.id === volunteerId);
        if (vol) vol.status = 'on_task';

        logActivity(store, {
          actor: volunteerName,
          actorRole: actor.role,
          action: 'Pickup claimed',
          category: 'pickup',
          entityType: 'pickup_task',
          entityId: task.id,
          summary: `${volunteerName} claimed pickup of ${task.quantity} ${task.itemType} (${task.collectionPointName} → ${task.shelterName}).`,
        });
        saveIdempotency(store, idemKey, 200, task);
        writeStore(store);
        return { status: 200, payload: task };
      });
      return sendJson(req, res, result.status, result.payload, result.replayed ? { 'X-Idempotent-Replay': 'true' } : {});
    }

    const collectMatch = pathname.match(/^\/api\/pickups\/([^/]+)\/collect$/);
    if (collectMatch && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin', 'volunteer']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const task = store.pickupTasks.find((t) => t.id === collectMatch[1]);
        if (!task) return { status: 404, payload: { error: 'Pickup task not found.' } };
        if (task.status !== 'claimed') {
          return {
            status: 409,
            payload: {
              error: `Only claimed tasks can be confirmed collected (current status: ${task.status}).`,
              code: 'INVALID_TASK_TRANSITION',
            },
          };
        }
        task.status = 'collected';
        task.collectedAt = new Date().toISOString();
        task.scheduledWindow = 'In Transit to shelter';
        task.version += 1;

        logActivity(store, {
          actor: actor.name || task.claimedByName || 'Volunteer',
          actorRole: actor.role,
          action: 'Pickup collected',
          category: 'pickup',
          entityType: 'pickup_task',
          entityId: task.id,
          summary: `Confirmed collection of ${task.quantity} ${task.itemType} from ${task.collectionPointName}.`,
        });
        writeStore(store);
        return { status: 200, payload: task };
      });
      return sendJson(req, res, result.status, result.payload);
    }

    const deliverMatch = pathname.match(/^\/api\/pickups\/([^/]+)\/deliver$/);
    if (deliverMatch && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin', 'volunteer']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);
      const idemKey = getIdempotencyKey(req);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const replay = checkIdempotency(store, idemKey);
        if (replay) return replay;

        const task = store.pickupTasks.find((t) => t.id === deliverMatch[1]);
        if (!task) return { status: 404, payload: { error: 'Pickup task not found.' } };
        if (task.status === 'delivered') {
          return {
            status: 409,
            payload: {
              code: 'ALREADY_DELIVERED',
              error: 'This delivery is already finalized and cannot be modified or reversed.',
            },
          };
        }
        if (task.status !== 'collected' && task.status !== 'claimed') {
          return {
            status: 409,
            payload: {
              code: 'INVALID_TASK_TRANSITION',
              error: `Cannot confirm delivery from status "${task.status}".`,
            },
          };
        }

        const deliveredQty = task.quantity;
        task.status = 'delivered';
        task.deliveredQuantity = deliveredQty;
        task.deliveredAt = new Date().toISOString();
        task.scheduledWindow = 'Completed';
        task.version += 1;

        const inv = store.inventory.find(
          (i) => i.collectionPointId === task.collectionPointId && i.itemType === task.itemType
        );
        if (inv) {
          const dec = Math.min(inv.reservedQuantity, deliveredQty);
          inv.reservedQuantity -= dec;
          inv.deliveredQuantity += deliveredQty;
          inv.totalQuantity = inv.availableQuantity + inv.reservedQuantity;
          inv.lastUpdated = new Date().toISOString();
          inv.version += 1;
        }

        const reqItem = store.shelterRequests.find((r) => r.id === task.shelterRequestId);
        if (reqItem) {
          if (task.itemType === 'blankets') reqItem.blanketsDelivered += deliveredQty;
          if (task.itemType === 'jackets') reqItem.jacketsDelivered += deliveredQty;
          reqItem.updatedAt = new Date().toISOString();
          recalcRequestStatus(reqItem, store);
        }

        const alloc = store.allocations.find((a) => a.id === task.allocationId);
        if (alloc) alloc.status = 'completed';

        const vol = store.volunteers.find((v) => v.id === task.claimedById);
        if (vol) {
          vol.completedDeliveries += 1;
          vol.status = 'available';
        }

        let rem = deliveredQty;
        for (const d of store.donations) {
          if (rem <= 0) break;
          if (d.collectionPointId === task.collectionPointId && d.itemType === task.itemType) {
            const undeliv = d.quantity - d.deliveredQuantity;
            if (undeliv > 0) {
              const add = Math.min(undeliv, rem);
              d.deliveredQuantity += add;
              d.status = d.deliveredQuantity >= d.quantity ? 'delivered' : 'in_transit';
              rem -= add;
            }
          }
        }

        logActivity(store, {
          actor: actor.name || task.claimedByName || 'Volunteer',
          actorRole: actor.role,
          action: 'Delivery completed',
          category: 'delivery',
          entityType: 'pickup_task',
          entityId: task.id,
          summary: `Verified delivery of ${deliveredQty} ${task.itemType} to ${task.shelterName}.`,
        });
        saveIdempotency(store, idemKey, 200, task);
        writeStore(store);
        return { status: 200, payload: task };
      });
      return sendJson(req, res, result.status, result.payload, result.replayed ? { 'X-Idempotent-Replay': 'true' } : {});
    }

    if (pathname === '/api/reconciliations' && req.method === 'GET') {
      const store = readStore();
      return sendJson(req, res, 200, store.reconciliations);
    }

    const releaseMatch = pathname.match(/^\/api\/reconciliations\/([^/]+)\/release$/);
    if (releaseMatch && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const rec = store.reconciliations.find((r) => r.id === releaseMatch[1]);
        if (!rec) return { status: 404, payload: { error: 'Reconciliation record not found.' } };
        if (rec.status === 'resolved') {
          return { status: 409, payload: { error: 'This reconciliation is already resolved.' } };
        }

        const reqItem = store.shelterRequests.find((r) => r.id === rec.shelterRequestId);
        const releaseQty = Math.max(
          0,
          Math.min(rec.excessAllocation, rec.existingAllocation - rec.completedQuantity)
        );
        if (releaseQty <= 0) {
          return {
            status: 409,
            payload: {
              code: 'NO_UNCOMMITTED_EXCESS',
              error: 'No uncommitted excess stock remains to release. Completed deliveries are never cancelled.',
            },
          };
        }

        let remainingToTrim = releaseQty;
        for (const taskId of rec.affectedTaskIds) {
          if (remainingToTrim <= 0) break;
          const task = store.pickupTasks.find((t) => t.id === taskId);
          if (!task || task.status === 'delivered' || task.status === 'cancelled') continue;
          const trim = Math.min(task.quantity, remainingToTrim);
          task.quantity -= trim;
          remainingToTrim -= trim;
          if (task.quantity === 0) {
            task.status = 'cancelled';
            task.scheduledWindow = 'Cancelled (Excess Released)';
          } else {
            task.scheduledWindow = 'Adjusted — Ready for pickup';
            task.notes = `Quantity adjusted after shelter requirement change (${rec.originalRequirement} → ${rec.updatedRequirement}).`;
          }
          task.version += 1;
        }

        const alloc = store.allocations.find(
          (a) => a.shelterRequestId === rec.shelterRequestId && a.itemType === rec.itemType && a.status !== 'completed'
        );
        const cpId = alloc?.collectionPointId || 'cp-02';
        const inv = store.inventory.find(
          (i) => i.collectionPointId === cpId && i.itemType === rec.itemType
        );
        if (inv) {
          const move = Math.min(inv.reservedQuantity, releaseQty);
          inv.reservedQuantity -= move;
          inv.availableQuantity += move;
          inv.totalQuantity = inv.availableQuantity + inv.reservedQuantity;
          inv.lastUpdated = new Date().toISOString();
          inv.version += 1;
        }
        if (alloc) {
          alloc.quantity = Math.max(rec.completedQuantity, alloc.quantity - releaseQty);
          alloc.status = 'partially_released';
        }
        if (reqItem) {
          if (rec.itemType === 'blankets') {
            reqItem.blanketsAllocated = Math.max(reqItem.blanketsDelivered, reqItem.blanketsAllocated - releaseQty);
          } else {
            reqItem.jacketsAllocated = Math.max(reqItem.jacketsDelivered, reqItem.jacketsAllocated - releaseQty);
          }
        }

        rec.status = 'resolved';
        rec.resolvedAt = new Date().toISOString();
        rec.resolvedBy = actor.name;
        rec.resolutionNotes = `Released ${releaseQty} uncommitted ${rec.itemType} back to ${inv?.collectionPointName || 'depot'} available stock. Completed deliveries (${rec.completedQuantity}) preserved.`;

        if (reqItem) recalcRequestStatus(reqItem, store);

        logActivity(store, {
          actor: actor.name,
          actorRole: actor.role,
          action: 'Allocation reconciled',
          category: 'reconciliation',
          entityType: 'reconciliation',
          entityId: rec.id,
          summary: `Released ${releaseQty} excess ${rec.itemType} from ${rec.shelterName} back to available inventory. ${rec.completedQuantity} delivered units preserved.`,
        });

        writeStore(store);
        return { status: 200, payload: { reconciliation: rec, inventory: inv } };
      });
      return sendJson(req, res, result.status, result.payload);
    }

    const reallocMatch = pathname.match(/^\/api\/reconciliations\/([^/]+)\/reallocate$/);
    if (reallocMatch && req.method === 'POST') {
      const body = await readBody(req);
      const actor = resolveActor(req, body);
      const authErr = requireRole(actor, ['admin']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const { targetShelterRequestId } = body;
      const result = await withStoreLock(async () => {
        const store = readStore();
        const rec = store.reconciliations.find((r) => r.id === reallocMatch[1]);
        if (!rec) return { status: 404, payload: { error: 'Reconciliation record not found.' } };
        if (rec.status === 'resolved') {
          return { status: 409, payload: { error: 'This reconciliation is already resolved.' } };
        }
        if (targetShelterRequestId === rec.shelterRequestId) {
          return { status: 400, payload: { error: 'Target shelter must differ from source shelter.' } };
        }
        const targetReq = store.shelterRequests.find((r) => r.id === targetShelterRequestId);
        if (!targetReq) return { status: 404, payload: { error: 'Target shelter request not found.' } };

        const moveQty = Math.max(
          0,
          Math.min(rec.excessAllocation, rec.existingAllocation - rec.completedQuantity)
        );
        if (moveQty <= 0) {
          return {
            status: 409,
            payload: { error: 'No uncommitted excess stock remains to reallocate.' },
          };
        }
        const sourceReq = store.shelterRequests.find((r) => r.id === rec.shelterRequestId);

        let remaining = moveQty;
        let cpId = 'cp-02';
        let cpName = 'Northside Library Depot';
        for (const taskId of rec.affectedTaskIds) {
          if (remaining <= 0) break;
          const t = store.pickupTasks.find((pt) => pt.id === taskId);
          if (!t || t.status === 'delivered' || t.status === 'cancelled') continue;
          cpId = t.collectionPointId;
          cpName = t.collectionPointName;
          const trim = Math.min(t.quantity, remaining);
          t.quantity -= trim;
          remaining -= trim;
          if (t.quantity === 0) t.status = 'cancelled';
          t.version += 1;
        }

        if (sourceReq) {
          if (rec.itemType === 'blankets') sourceReq.blanketsAllocated -= moveQty;
          else sourceReq.jacketsAllocated -= moveQty;
        }
        if (rec.itemType === 'blankets') targetReq.blanketsAllocated += moveQty;
        else targetReq.jacketsAllocated += moveQty;

        const newAlloc = {
          id: makeId('alc'),
          shelterRequestId: targetReq.id,
          shelterName: targetReq.shelterName,
          collectionPointId: cpId,
          collectionPointName: cpName,
          itemType: rec.itemType,
          quantity: moveQty,
          status: 'approved',
          distanceKm: haversineKm(targetReq.lat, targetReq.lng, 28.6692, 77.2219),
          matchScore: 90,
          matchReason: `Reallocated excess uncommitted stock from ${rec.shelterName} following requirement reduction.`,
          approvedBy: actor.name,
          approvedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          isDemo: true,
        };
        store.allocations.unshift(newAlloc);

        const newTask = {
          id: makeId('tsk'),
          allocationId: newAlloc.id,
          collectionPointId: cpId,
          collectionPointName: cpName,
          shelterRequestId: targetReq.id,
          shelterName: targetReq.shelterName,
          itemType: rec.itemType,
          quantity: moveQty,
          deliveredQuantity: 0,
          status: 'open',
          claimedById: null,
          claimedByName: null,
          claimedAt: null,
          collectedAt: null,
          deliveredAt: null,
          scheduledWindow: 'Reallocated — Ready for pickup',
          notes: `Reallocated from ${rec.shelterName} excess stock.`,
          version: 1,
          createdAt: new Date().toISOString(),
          isDemo: true,
        };
        store.pickupTasks.unshift(newTask);

        rec.status = 'resolved';
        rec.resolvedAt = new Date().toISOString();
        rec.resolvedBy = actor.name;
        rec.resolutionNotes = `Reallocated ${moveQty} excess ${rec.itemType} directly to ${targetReq.shelterName} (task ${newTask.id}).`;

        if (sourceReq) recalcRequestStatus(sourceReq, store);
        recalcRequestStatus(targetReq, store);

        logActivity(store, {
          actor: actor.name,
          actorRole: actor.role,
          action: 'Stock reallocated',
          category: 'reconciliation',
          entityType: 'reconciliation',
          entityId: rec.id,
          summary: `Reallocated ${moveQty} excess ${rec.itemType} from ${rec.shelterName} to ${targetReq.shelterName}.`,
        });
        writeStore(store);
        return { status: 200, payload: { reconciliation: rec, allocation: newAlloc, task: newTask } };
      });
      return sendJson(req, res, result.status, result.payload);
    }

    const notifyMatch = pathname.match(/^\/api\/reconciliations\/([^/]+)\/notify$/);
    if (notifyMatch && req.method === 'POST') {
      const actor = resolveActor(req);
      const authErr = requireRole(actor, ['admin']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const result = await withStoreLock(async () => {
        const store = readStore();
        const rec = store.reconciliations.find((r) => r.id === notifyMatch[1]);
        if (!rec) return { status: 404, payload: { error: 'Reconciliation record not found.' } };
        pushNotification(store, {
          recipientRole: 'volunteer',
          recipientName: 'Affected Volunteers',
          title: `Pickup adjustment for ${rec.shelterName}`,
          message: `Requirement updated from ${rec.originalRequirement} to ${rec.updatedRequirement} ${rec.itemType}. Please check updated pickup task quantity before loading.`,
        });
        logActivity(store, {
          actor: actor.name,
          actorRole: actor.role,
          action: 'Volunteers notified',
          category: 'reconciliation',
          entityType: 'reconciliation',
          entityId: rec.id,
          summary: `Sent update alert to volunteers assigned to ${rec.shelterName} tasks.`,
        });
        writeStore(store);
        return { status: 200, payload: { ok: true } };
      });
      return sendJson(req, res, result.status, result.payload);
    }

    if (pathname === '/api/volunteers' && req.method === 'GET') {
      const store = readStore();
      const enriched = store.volunteers.map((v) => ({
        ...v,
        activeTasksCount: store.pickupTasks.filter(
          (t) => t.claimedById === v.id && (t.status === 'claimed' || t.status === 'collected')
        ).length,
      }));
      return sendJson(req, res, 200, enriched);
    }

    if (pathname === '/api/activity' && req.method === 'GET') {
      const store = readStore();
      return sendJson(req, res, 200, store.activityLog);
    }

    if (pathname === '/api/notifications/read-all' && req.method === 'POST') {
      await withStoreLock(async () => {
        const store = readStore();
        store.notifications.forEach((n) => (n.read = true));
        writeStore(store);
      });
      return sendJson(req, res, 200, { ok: true });
    }

    const noteMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
    if (noteMatch && req.method === 'POST') {
      await withStoreLock(async () => {
        const store = readStore();
        const n = store.notifications.find((item) => item.id === noteMatch[1]);
        if (n) n.read = true;
        writeStore(store);
      });
      return sendJson(req, res, 200, { ok: true });
    }

    if (pathname === '/api/demo/reset' && req.method === 'POST') {
      const actor = resolveActor(req);
      const authErr = requireRole(actor, ['admin']);
      if (authErr) return sendJson(req, res, authErr.status, authErr);

      const overview = await withStoreLock(async () => {
        const seed = createSeedData();
        seed.idempotencyKeys = {};
        writeStore(seed);
        return computeOverview(seed);
      });
      return sendJson(req, res, 200, { ok: true, overview });
    }

    return sendJson(req, res, 404, { error: `Route not found: ${req.method} ${pathname}` });
  } catch (err) {
    console.error('API Error:', err);
    return sendJson(req, res, 500, { error: err?.message || 'Internal server error' });
  }
});

ensureStore();
server.listen(PORT, () => {
  console.log(`[Blanket Run API] listening on http://localhost:${PORT} (auth=${AUTH_MODE})`);
});
