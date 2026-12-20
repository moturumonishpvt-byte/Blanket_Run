export type ItemType = 'blankets' | 'jackets';
export type UrgencyLevel = 'critical' | 'high' | 'medium' | 'low';
export type UserRole = 'admin' | 'donor' | 'shelter' | 'volunteer';

export interface CollectionPoint {
  id: string;
  name: string;
  address: string;
  district: string;
  lat: number | null;
  lng: number | null;
  contactName: string;
  contactPhone?: string;
  openHours: string;
  capacity: number;
  status: 'active' | 'paused';
  totalAvailable?: number;
  totalReserved?: number;
  totalDelivered?: number;
  isDemo: boolean;
}

export interface InventoryRecord {
  id: string;
  collectionPointId: string;
  collectionPointName: string;
  itemType: ItemType;
  totalQuantity: number;
  availableQuantity: number;
  reservedQuantity: number;
  deliveredQuantity: number;
  unit: string;
  lastUpdated: string;
  version: number;
  isDemo: boolean;
}

export interface Donation {
  tracked?: boolean;
  adjustedQuantity?: number;
  id: string;
  donorName: string;
  donorOrg: string;
  collectionPointId: string;
  collectionPointName: string;
  itemType: ItemType;
  quantity: number;
  allocatedQuantity: number;
  deliveredQuantity: number;
  status: 'registered' | 'partially_allocated' | 'allocated' | 'in_transit' | 'delivered';
  notes: string;
  createdAt: string;
  isDemo: boolean;
}

export interface ShelterRequest {
  id: string;
  shelterName: string;
  location: string;
  district: string;
  contactName: string;
  lat: number | null;
  lng: number | null;
  blanketsNeeded: number;
  jacketsNeeded: number;
  blanketsAllocated: number;
  jacketsAllocated: number;
  blanketsDelivered: number;
  jacketsDelivered: number;
  originalBlanketsNeeded: number;
  originalJacketsNeeded: number;
  urgency: UrgencyLevel;
  status:
    | 'open'
    | 'partially_allocated'
    | 'allocated'
    | 'fulfilled'
    | 'reconciliation_needed';
  notes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  isDemo: boolean;
}

export interface Allocation {
  id: string;
  shelterRequestId: string;
  shelterName: string;
  collectionPointId: string;
  collectionPointName: string;
  itemType: ItemType;
  quantity: number;
  status: 'proposed' | 'approved' | 'in_transit' | 'completed' | 'released' | 'partially_released';
  distanceKm: number | null;
  matchScore: number | null;
  matchReason: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
  isDemo: boolean;
}

export interface AllocationCandidate {
  dismissed?: boolean;
  collectionPointId: string;
  collectionPointName: string;
  district: string;
  address: string;
  openHours: string;
  itemType: ItemType;
  availableQuantity: number;
  reservedQuantity: number;
  distanceKm: number | null;
  sameDistrict: boolean;
  matchScore: number;
  recommendedQuantity: number;
  matchReason: string;
}

export interface AllocationRecommendationGroup {
  itemType: ItemType;
  needed: number;
  allocated: number;
  remainingNeed: number;
  candidates: AllocationCandidate[];
}

export interface AllocationRecommendationsResponse {
  shelterRequest: ShelterRequest;
  recommendations: AllocationRecommendationGroup[];
  note: string;
}

export interface PickupTask {
  id: string;
  allocationId: string;
  collectionPointId: string;
  collectionPointName: string;
  shelterRequestId: string;
  shelterName: string;
  itemType: ItemType;
  quantity: number;
  deliveredQuantity: number;
  status: 'open' | 'claimed' | 'collected' | 'delivered' | 'conflict' | 'cancelled';
  claimedById: string | null;
  claimedByRole?: UserRole;
  claimedByName: string | null;
  claimedAt: string | null;
  collectedAt: string | null;
  deliveredAt: string | null;
  scheduledWindow: string;
  notes: string;
  version: number;
  createdAt: string;
  isDemo: boolean;
}

export interface Reconciliation {
  id: string;
  shelterRequestId: string;
  shelterName: string;
  itemType: ItemType;
  originalRequirement: number;
  updatedRequirement: number;
  existingAllocation: number;
  completedQuantity: number;
  remainingNeeded: number;
  excessAllocation: number;
  affectedTaskIds: string[];
  status: 'pending' | 'resolved';
  resolutionNotes: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  createdAt: string;
  isDemo: boolean;
}

export interface Volunteer {
  id: string;
  name: string;
  phone: string;
  vehicleType: string;
  district: string;
  completedDeliveries: number;
  activeTasksCount?: number;
  status: 'available' | 'on_task' | 'offline';
  isDemo: boolean;
}

export interface ActivityEntry {
  id: string;
  actor: string;
  actorRole: string;
  action: string;
  category:
    | 'donation'
    | 'inventory'
    | 'request'
    | 'allocation'
    | 'pickup'
    | 'reconciliation'
    | 'delivery'
    | 'system';
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
  isDemo: boolean;
}

export interface AppNotification {
  id: string;
  recipientRole: string;
  recipientName?: string;
  title: string;
  message: string;
  read: boolean;
  timestamp: string;
  isDemo: boolean;
}

export interface OverviewData {
  kpis: {
    availableBlankets: number;
    reservedBlankets: number;
    deliveredBlankets: number;
    availableJackets: number;
    reservedJackets: number;
    deliveredJackets: number;
    activeShelterRequests: number;
    activePickupTasks: number;
    pendingApprovalsCount: number;
    reconciliationAlertsCount: number;
    completedDeliveriesCount: number;
    totalDeliveredUnits: number;
  };
  inventoryByPoint: Array<{
    collectionPointId: string;
    name: string;
    shortName: string;
    district: string;
    blanketsAvailable: number;
    blanketsReserved: number;
    jacketsAvailable: number;
    jacketsReserved: number;
    availableTotal: number;
    reservedTotal: number;
  }>;
  demandByShelter: Array<{
    id: string;
    name: string;
    shortName: string;
    urgency: UrgencyLevel;
    blanketsRemaining: number;
    jacketsRemaining: number;
    delivered: number;
    allocated: number;
    needed: number;
  }>;
  pendingAllocations: Allocation[];
  pendingReconciliations: Reconciliation[];
  recentActivity: ActivityEntry[];
  recentPickups: PickupTask[];
}

export interface AppStateResponse {
  meta: { isDemo: boolean; demoLabel: string; lastResetAt: string };
  collectionPoints: CollectionPoint[];
  inventory: InventoryRecord[];
  volunteers: Volunteer[];
  shelterRequests: ShelterRequest[];
  donations: Donation[];
  allocations: Allocation[];
  pickupTasks: PickupTask[];
  reconciliations: Reconciliation[];
  activityLog: ActivityEntry[];
  notifications: AppNotification[];
  overview: OverviewData;
}
