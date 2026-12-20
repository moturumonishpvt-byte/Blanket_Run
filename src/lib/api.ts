import { fetchAuthSession } from 'aws-amplify/auth';
import type {
  AppNotification,
  ActivityEntry,
  Allocation,
  AllocationRecommendationsResponse,
  AppStateResponse,
  CollectionPoint,
  Donation,
  InventoryRecord,
  OverviewData,
  PickupTask,
  Reconciliation,
  ShelterRequest,
  Volunteer,
} from '../types';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '').replace(/(\/api)+$/, '/api');
if (import.meta.env.MODE === 'rehearsal' ? BASE_URL !== '/api' : import.meta.env.PROD && !/^https:\/\/[^/]+\/api$/.test(BASE_URL)) {
  throw new Error('Configure an HTTPS API URL ending in /api.');
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;

  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.code = typeof data?.code === 'string' ? data.code : undefined;
  }
}

async function getBearerToken(): Promise<string | null> {
  try {
    const session = await fetchAuthSession();
    return session.tokens?.accessToken?.toString() || null;
  } catch {
    return null;
  }
}

const inflight = new Map<string, Promise<unknown>>();
const retryKeys = new Map<string, string>();

async function request<T>(path: string, options: RequestInit = {}, isPublic = false): Promise<T> {
  if (!options.method || options.method === 'GET') return send<T>(path, options, isPublic);
  const session = await fetchAuthSession();
  const token = session.tokens?.accessToken;
  if (!token) {
    window.dispatchEvent(new Event('blanket-session-expired'));
    throw new ApiError('Session expired. Sign in again.', 401);
  }
  const scope = JSON.stringify([token.payload.sub, options.method, path, options.body]);
  const prior = inflight.get(scope);
  if (prior) return prior as Promise<T>;
  const key = retryKeys.get(scope) ?? crypto.randomUUID();
  const work = send<T>(path, {...options, headers: {'Idempotency-Key': key}}, false, token.toString())
    .then(value => { retryKeys.delete(scope); return value; })
    .catch(error => {
      if (error instanceof ApiError && error.status < 500) retryKeys.delete(scope);
      else retryKeys.set(scope, key);
      throw error;
    }).finally(() => inflight.delete(scope));
  inflight.set(scope, work);
  return work;
}

async function send<T>(path: string, options: RequestInit = {}, isPublic = false, access?: string): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (!isPublic) {
    const token = access || await getBearerToken();
    if (!token) {
      throw new ApiError('Authentication required. Please sign in.', 401);
    }
    if (options.method && options.method !== 'GET') headers['Idempotency-Key'] ??= crypto.randomUUID();
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });
  const payload = await res.json().catch(() => ({}));
  if (res.status === 401 && !isPublic) window.dispatchEvent(new Event('blanket-session-expired'));
  if (!res.ok) {
    throw new ApiError(
      payload?.error || payload?.message || `Request failed with status ${res.status}`,
      res.status,
      payload
    );
  }
  return payload as T;
}

export interface ShelterProfile {
  shelterName: string; district: string; location: string; contactName: string; contactPhone: string;
  lat?: number | null; lng?: number | null; version: number;
}

export const api = {
  getProfile: () => request<Partial<ShelterProfile>>('/profile'),
  saveProfile: (body: Omit<ShelterProfile, 'version'> & { expectedVersion: number }) =>
    request<ShelterProfile>('/profile', {method: 'PATCH', body: JSON.stringify(body)}),
  extractRequest: (text: string) =>
    request<{blanketsNeeded: number; jacketsNeeded: number; urgency: ShelterRequest['urgency']; cues: string[]}>(
      '/shelters/extract', {method: 'POST', body: JSON.stringify({text})}),
  getHealth: () => request<{ ok: boolean; service: string; authMode: string }>('/health', {}, true),
  getNotifications: () => request<AppNotification[]>('/notifications'),
  getState: () => request<AppStateResponse>('/state'),
  getOverview: () => request<OverviewData>('/overview'),
  getCollectionPoints: () => request<CollectionPoint[]>('/collection-points'),
  createCollectionPoint: (body: Partial<CollectionPoint> & { actorName?: string }) =>
    request<CollectionPoint>('/collection-points', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getInventory: () => request<InventoryRecord[]>('/inventory'),
  adjustInventory: (body: { inventoryId: string; delta: number; reason?: string; actorName?: string }) =>
    request<InventoryRecord>('/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getDonations: () => request<Donation[]>('/donations'),
  createDonation: (body: {
    donorName: string;
    donorOrg?: string;
    collectionPointId: string;
    itemType: string;
    quantity: number;
    notes?: string;
  }) =>
    request<{ donation: Donation }>('/donations', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getShelters: () => request<ShelterRequest[]>('/shelters'),
  createShelterRequest: (body: {
    shelterName: string;
    location: string;
    district: string;
    contactName?: string;
    blanketsNeeded: number;
    jacketsNeeded: number;
    urgency: string;
    notes?: string;
  }) =>
    request<ShelterRequest>('/shelters', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateShelterRequest: (
    id: string,
    body: {
      expectedVersion?: number;
      blanketsNeeded?: number;
      jacketsNeeded?: number;
      urgency?: string;
      notes?: string;
      actorName?: string;
      actorRole?: string;
    }
  ) =>
    request<{ shelterRequest: ShelterRequest; reconciliations: Reconciliation[] }>(
      `/shelters/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      }
    ),
  getAllocations: () => request<Allocation[]>('/allocations'),
  getRecommendations: (requestId: string) =>
    request<AllocationRecommendationsResponse>(`/allocations/recommendations/${requestId}`),
  approveAllocation: (body: {
    shelterRequestId: string;
    collectionPointId: string;
    itemType: string;
    quantity: number;
    actorName?: string;
    proposalId?: string;
    matchReason?: string;
    distanceKm?: number | null;
    matchScore?: number;
  }) =>
    request<{ allocation: Allocation; task: PickupTask; inventory: InventoryRecord }>(
      '/allocations/approve',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  reviewRecommendation: (body: {
    shelterRequestId: string; collectionPointId: string; itemType: string;
    expectedVersion: number; dismiss: boolean;
  }) => request<{ dismissed: boolean }>('/allocations/review', { method: 'POST', body: JSON.stringify(body) }),
  rejectAllocation: (id: string) =>
    request<Allocation>(`/allocations/${id}/reject`, { method: 'POST' }),
  getPickups: () => request<PickupTask[]>('/pickups'),
  claimPickup: (
    id: string,
    body: { volunteerId: string; volunteerName: string; expectedVersion?: number }
  ) =>
    request<PickupTask>(`/pickups/${id}/claim`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  collectPickup: (id: string, body: { actorName?: string; expectedVersion?: number } = {}) =>
    request<PickupTask>(`/pickups/${id}/collect`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deliverPickup: (id: string, body: { actorName?: string } = {}) =>
    request<PickupTask>(`/pickups/${id}/deliver`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getReconciliations: () => request<Reconciliation[]>('/reconciliations'),
  releaseReconciliation: (id: string, body: { actorName?: string } = {}) =>
    request<{ reconciliation: Reconciliation }>(
      `/reconciliations/${id}/release`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  reallocateReconciliation: (
    id: string,
    body: { targetShelterRequestId: string; actorName?: string }
  ) =>
    request<{ reconciliation: Reconciliation; allocation: Allocation; task: PickupTask }>(
      `/reconciliations/${id}/reallocate`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  notifyReconciliation: (id: string) =>
    request<{ ok: boolean }>(`/reconciliations/${id}/notify`, { method: 'POST' }),
  getVolunteers: () => request<Volunteer[]>('/volunteers'),
  getActivity: () => request<ActivityEntry[]>('/activity'),
  markNotificationRead: (id: string) =>
    request<{ ok: boolean }>(`/notifications/${id}/read`, { method: 'POST' }),
  markAllNotificationsRead: () =>
    request<{ ok: boolean }>('/notifications/read-all', { method: 'POST' }),
  resetDemo: () => request<{ ok: boolean }>('/demo/reset', { method: 'POST' }),
};
