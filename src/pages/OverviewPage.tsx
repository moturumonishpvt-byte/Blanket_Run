import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Clock,
  Layers,
  Scale,
  Shirt,
  Truck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppState } from '../hooks/useAppData';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge, StatusBadge, UrgencyBadge } from '../components/ui/Badge';
import {
  DemoNotice,
  ErrorState,
  PageHeader,
  Skeleton,
  StatCard,
} from '../components/ui/Feedback';
import { formatRelativeTime } from '../lib/utils';

export function OverviewPage() {
  const { data, isLoading, error, refetch } = useAppState();

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-72" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-12">
          <Skeleton className="h-80 lg:col-span-7" />
          <Skeleton className="h-80 lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Backend API is unreachable.'}
        onRetry={() => refetch()}
      />
    );
  }

  const { overview } = data;
  const { kpis } = overview;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations Overview"
        subtitle="Monitor winter relief inventory, shelter demand and volunteer pickups."
        actions={
          <>
            <Link to="/app/allocations">
              <Button variant="outline" size="sm">
                <Scale className="h-3.5 w-3.5" />
                Review Allocations ({kpis.pendingApprovalsCount})
              </Button>
            </Link>
            <Link to="/app/shelters">
              <Button size="sm">
                New Shelter Request
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </>
        }
      />

      {/* Conflict / Reconciliation Alert Banner */}
      {overview.pendingReconciliations.length > 0 && (
        <div className="flex flex-col gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D64545]" />
            <div>
              <h3 className="text-sm font-semibold text-[#102A43]">
                {overview.pendingReconciliations.length} shelter requirement change requires
                reconciliation
              </h3>
              <p className="mt-0.5 text-xs text-[#475569]">
                {overview.pendingReconciliations[0].shelterName} changed{' '}
                {overview.pendingReconciliations[0].itemType} need from{' '}
                {overview.pendingReconciliations[0].originalRequirement} to{' '}
                {overview.pendingReconciliations[0].updatedRequirement}.{' '}
                {overview.pendingReconciliations[0].excessAllocation} allocated units exceed updated
                demand.
              </p>
            </div>
          </div>
          <Link to="/app/reconciliation">
            <Button variant="danger" size="sm">
              Reconcile Now
            </Button>
          </Link>
        </div>
      )}

      {/* Primary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Available Blankets"
          value={kpis.availableBlankets}
          sublabel="Ready for allocation across 4 hubs"
          icon={Layers}
          accent="blue"
          footer={
            <div className="flex items-center justify-between text-[#64748B]">
              <span>Reserved: <strong className="text-[#102A43]">{kpis.reservedBlankets}</strong></span>
              <span>Delivered: <strong className="text-[#16845C]">{kpis.deliveredBlankets}</strong></span>
            </div>
          }
        />
        <StatCard
          label="Available Jackets"
          value={kpis.availableJackets}
          sublabel="Ready for allocation across 4 hubs"
          icon={Shirt}
          accent="navy"
          footer={
            <div className="flex items-center justify-between text-[#64748B]">
              <span>Reserved: <strong className="text-[#102A43]">{kpis.reservedJackets}</strong></span>
              <span>Delivered: <strong className="text-[#16845C]">{kpis.deliveredJackets}</strong></span>
            </div>
          }
        />
        <StatCard
          label="Active Shelter Requests"
          value={kpis.activeShelterRequests}
          sublabel="Unfulfilled or pending review"
          icon={ClipboardList}
          accent={kpis.reconciliationAlertsCount > 0 ? 'warning' : 'blue'}
          footer={
            <Link to="/app/shelters" className="inline-flex items-center gap-1 font-medium text-[#1762B5] hover:underline">
              Inspect shelter demand <ArrowRight className="h-3 w-3" />
            </Link>
          }
        />
        <StatCard
          label="Active Pickup Tasks"
          value={kpis.activePickupTasks}
          sublabel="Open, claimed, or in transit"
          icon={Truck}
          accent="success"
          footer={
            <div className="flex items-center justify-between text-[#64748B]">
              <span>Verified deliveries: <strong className="text-[#16845C]">{kpis.completedDeliveriesCount}</strong></span>
              <Link to="/app/pickups" className="font-medium text-[#1762B5] hover:underline">View</Link>
            </div>
          }
        />
      </div>

      {/* Charts & Core Operational Snapshot */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Collection-point inventory availability</CardTitle>
              <CardDescription>
                Available vs. reserved units across all active depots (blankets & jackets)
              </CardDescription>
            </div>
            <Link to="/app/inventory" className="text-xs font-medium text-[#1762B5] hover:underline">
              Manage inventory
            </Link>
          </CardHeader>
          <CardContent>
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={overview.inventoryByPoint}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="shortName"
                    tick={{ fill: '#64748B', fontSize: 12 }}
                    axisLine={{ stroke: '#DCE5EE' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#64748B', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #DCE5EE',
                      fontSize: '12px',
                      boxShadow: '0 8px 20px rgba(16,42,67,0.08)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="availableTotal"
                    name="Available"
                    fill="#1762B5"
                    radius={[4, 4, 0, 0]}
                    barSize={24}
                  />
                  <Bar
                    dataKey="reservedTotal"
                    name="Reserved"
                    fill="#70B7E8"
                    radius={[4, 4, 0, 0]}
                    barSize={24}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Pending Allocation Approvals */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <div>
              <CardTitle>Pending allocation approvals</CardTitle>
              <CardDescription>
                Admin sign-off required before stock is reserved
              </CardDescription>
            </div>
            <Badge tone="warning" dot>
              {overview.pendingAllocations.length} waiting
            </Badge>
          </CardHeader>
          <CardContent className="divide-y divide-[#EDF2F7] p-0">
            {overview.pendingAllocations.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-[#16845C]" />
                <p className="text-xs font-medium text-[#102A43]">All proposed matches reviewed</p>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Generate new allocation suggestions from the Allocations screen.
                </p>
              </div>
            ) : (
              overview.pendingAllocations.map((a) => (
                <div key={a.id} className="px-5 py-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#102A43]">
                        {a.shelterName}
                      </p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {a.quantity} {a.itemType} from {a.collectionPointName} ({a.distanceKm} km)
                      </p>
                    </div>
                    <Badge tone="blue">{a.matchScore}% match</Badge>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-[#64748B]">
                    {a.matchReason}
                  </p>
                  <div className="mt-3 flex justify-end">
                    <Link to={`/app/allocations?request=${a.shelterRequestId}`}>
                      <Button size="sm" variant="outline">
                        Review & Approve
                      </Button>
                    </Link>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Shelter Demand Overview & Recent Pickup Activity */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Shelter demand overview</CardTitle>
              <CardDescription>
                Remaining unallocated quantities prioritized by urgency
              </CardDescription>
            </div>
            <Link to="/app/shelters" className="text-xs font-medium text-[#1762B5] hover:underline">
              All requests
            </Link>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#DCE5EE] bg-[#F5F8FC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-5 py-2.5">Shelter</th>
                  <th className="px-3 py-2.5">Urgency</th>
                  <th className="px-3 py-2.5 text-right">Blankets Left</th>
                  <th className="px-3 py-2.5 text-right">Jackets Left</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7] text-xs">
                {overview.demandByShelter.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F5F8FC]/60">
                    <td className="px-5 py-3 font-medium text-[#102A43]">{s.name}</td>
                    <td className="px-3 py-3">
                      <UrgencyBadge urgency={s.urgency} />
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-[#102A43]">
                      {s.blanketsRemaining}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-[#102A43]">
                      {s.jacketsRemaining}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        to={`/app/allocations?request=${s.id}`}
                        className="font-medium text-[#1762B5] hover:underline"
                      >
                        Match
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Activity Feed */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <div>
              <CardTitle>Recent activity</CardTitle>
              <CardDescription>Auditable log of inventory and pickup events</CardDescription>
            </div>
            <Link to="/app/activity" className="text-xs font-medium text-[#1762B5] hover:underline">
              Full log
            </Link>
          </CardHeader>
          <CardContent className="space-y-3.5">
            {overview.recentActivity.slice(0, 6).map((act) => (
              <div key={act.id} className="flex items-start gap-3">
                <div className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EFF6FF] text-[#1762B5]">
                  <Clock className="h-3 w-3" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[#102A43]">
                      {act.action}
                    </span>
                    <span className="shrink-0 text-[10px] text-[#94A3B8]">
                      {formatRelativeTime(act.timestamp)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748B]">
                    {act.summary}
                  </p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Recent Pickups */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Recent pickup tasks</CardTitle>
            <CardDescription>Live volunteer dispatch status</CardDescription>
          </div>
          <Link to="/app/pickups" className="text-xs font-medium text-[#1762B5] hover:underline">
            Manage pickups
          </Link>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#DCE5EE] bg-[#F5F8FC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              <tr>
                <th className="px-5 py-2.5">Task</th>
                <th className="px-3 py-2.5">Collection Point</th>
                <th className="px-3 py-2.5">Destination Shelter</th>
                <th className="px-3 py-2.5">Supplies</th>
                <th className="px-3 py-2.5">Volunteer</th>
                <th className="px-5 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7] text-xs">
              {overview.recentPickups.map((t) => (
                <tr key={t.id} className="hover:bg-[#F5F8FC]/60">
                  <td className="px-5 py-3 font-mono text-[11px] text-[#64748B]">{t.id}</td>
                  <td className="px-3 py-3 font-medium text-[#102A43]">{t.collectionPointName}</td>
                  <td className="px-3 py-3 text-[#475569]">{t.shelterName}</td>
                  <td className="px-3 py-3 capitalize tabular-nums text-[#102A43]">
                    {t.quantity} {t.itemType}
                  </td>
                  <td className="px-3 py-3 text-[#475569]">
                    {t.claimedByName || <span className="text-[#94A3B8]">Unclaimed</span>}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <StatusBadge status={t.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {data.meta.isDemo && <DemoNotice compact />}
    </div>
  );
}
