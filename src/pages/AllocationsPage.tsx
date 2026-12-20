import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Info, MapPin, ShieldCheck } from 'lucide-react';
import { useAppState, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge, StatusBadge, UrgencyBadge } from '../components/ui/Badge';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui/Feedback';
import type { AllocationCandidate, ItemType } from '../types';

export function AllocationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, isLoading, error, refetch } = useAppState();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const priority = { critical: 0, high: 1, medium: 2, low: 3 };
  const requests = (data?.shelterRequests || []).filter(r => r.status !== 'fulfilled')
    .sort((a,b) => priority[a.urgency] - priority[b.urgency] || a.createdAt.localeCompare(b.createdAt));
  const paramRequest = searchParams.get('request');
  const [selectedId, setSelectedId] = useState<string>(paramRequest || '');
  const [approvingKey, setApprovingKey] = useState<string | null>(null);
  const [customQty, setCustomQty] = useState<Record<string, number>>({});

  useEffect(() => {
    if (paramRequest) {
      setSelectedId(paramRequest);
    } else if (!selectedId && requests.length > 0) {
      setSelectedId(requests[0].id);
    }
  }, [paramRequest, requests, selectedId]);

  const {
    data: recData,
    error: recError,
    isLoading: recLoading,
    refetch: refetchRec,
  } = useQuery({
    queryKey: ['recommendations', actor.sub, selectedId],
    queryFn: () => api.getRecommendations(selectedId),
    enabled: Boolean(selectedId),
  });

  const handleSelectRequest = (id: string) => {
    setCustomQty({});
    setSelectedId(id);
    setSearchParams({ request: id });
  };

  const review = async (cand: AllocationCandidate) => {
    if (!recData) return;
    setApprovingKey('review');
    try {
      await api.reviewRecommendation({
        shelterRequestId: selectedId, collectionPointId: cand.collectionPointId,
        itemType: cand.itemType, expectedVersion: recData.shelterRequest.version, dismiss: !cand.dismissed,
      });
      await invalidate();
      toast({ title: cand.dismissed ? 'Recommendation restored' : 'Rejected for current stock. No units reserved.', variant: 'success' });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Review failed', variant: 'error' });
    } finally {
      await refetchRec();
      setApprovingKey(null);
    }
  };

  const handleApprove = async (
    itemType: ItemType,
    cand: AllocationCandidate,
    qtyOverride?: number
  ) => {
    if (!selectedId) return;
    const key = `${itemType}-${cand.collectionPointId}`;
    const qty = qtyOverride ?? customQty[key] ?? cand.recommendedQuantity;
    if (!Number.isInteger(qty) || qty <= 0 || qty > cand.recommendedQuantity) {
      toast({ title: 'Enter a whole quantity within available stock and remaining demand', variant: 'warning' });
      return;
    }
    setApprovingKey(key);
    try {
      const result = await api.approveAllocation({
        shelterRequestId: selectedId,
        collectionPointId: cand.collectionPointId,
        itemType,
        quantity: qty,
        actorName: actor.name,
        matchReason: cand.matchReason,
        distanceKm: cand.distanceKm,
        matchScore: cand.matchScore,
      });
      await invalidate();
      await refetchRec();
      toast({
        title: 'Allocation approved & stock reserved',
        description: `Reserved ${qty} ${itemType} at ${cand.collectionPointName}. Pickup task ${result.task.id} created.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Allocation failed',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setApprovingKey(null);
    }
  };

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load allocation workspace." onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Smart Allocation"
        subtitle="Compare shelter demand side-by-side with nearby collection-point supply. Admin approval is required before any stock is reserved."
      />

      {/* Explicit Human-in-the-loop Banner */}
      <div className="flex items-start gap-2.5 rounded-lg border border-[#70B7E8]/50 bg-[#F0F9FF] px-4 py-3 text-xs text-[#0C4A6E]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1762B5]" />
        <div>

          <strong>Human Approval Required:</strong> Scores use stock coverage, urgency, district and distance when coordinates are provided. No inventory is reserved and no pickup task is
          created until an operations admin clicks <strong>Approve & Reserve</strong>.
        </div>
      </div>

      {/* Side-by-side workspace */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Shelter Demand Selector */}
        <Card className="lg:col-span-4">
          <CardHeader>
            <div>
              <CardTitle>Shelter Demand</CardTitle>
              <CardDescription>Highest urgency first, then oldest request</CardDescription>
            </div>
          </CardHeader>
          <div className="divide-y divide-[#EDF2F7]">
            {requests.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                All shelter requests are fulfilled.
              </div>
            ) : (
              requests.map((reqItem) => {
                const bGap = Math.max(0, reqItem.blanketsNeeded - reqItem.blanketsAllocated);
                const jGap = Math.max(0, reqItem.jacketsNeeded - reqItem.jacketsAllocated);
                const active = reqItem.id === selectedId;
                return (
                  <button
                    key={reqItem.id}
                    type="button"
                    onClick={() => handleSelectRequest(reqItem.id)}
                    className={`w-full px-5 py-4 text-left transition-colors ${
                      active
                        ? 'border-l-2 border-l-[#1762B5] bg-[#EFF6FF]/60'
                        : 'hover:bg-[#F5F8FC]/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-[#102A43]">
                        {reqItem.shelterName}
                      </span>
                      <UrgencyBadge urgency={reqItem.urgency} />
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">{reqItem.location}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
                      <span className="text-[#475569]">
                        Blankets gap: <strong className="text-[#102A43]">{bGap}</strong>
                      </span>
                      <span className="text-[#475569]">
                        Jackets gap: <strong className="text-[#102A43]">{jGap}</strong>
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Right: Recommended Nearby Collection Points */}
        <div className="space-y-5 lg:col-span-8">
                  {recError ? <ErrorState message={recError.message} onRetry={() => refetchRec()} /> :
            !selectedId ? <p>Select an open request to view recommendations.</p> :
            recLoading || !recData ? (
            <Skeleton className="h-80 w-full" />
          ) : (
            <>
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>{recData.shelterRequest.shelterName}</CardTitle>
                    <CardDescription>
                      {recData.shelterRequest.location} · Contact:{' '}
                      {recData.shelterRequest.contactName}
                    </CardDescription>
                  </div>
                  <StatusBadge status={recData.shelterRequest.status} />
                </CardHeader>
                <CardContent className="space-y-6">
                  {recData.recommendations.map((group) => (
                    <div key={group.itemType} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2">
                        <h4 className="text-sm font-semibold capitalize text-[#102A43]">
                          {group.itemType} Supply Matching
                        </h4>
                        <div className="flex items-center gap-3 text-xs text-[#64748B]">
                          <span>Needed: <strong className="text-[#102A43]">{group.needed}</strong></span>
                          <span>Allocated: <strong className="text-[#1762B5]">{group.allocated}</strong></span>
                          <span>Remaining: <strong className="text-[#D64545]">{group.remainingNeed}</strong></span>
                        </div>
                      </div>

                      {group.remainingNeed > 0 && (() => {
                        const eligible = group.candidates.reduce((n,c) => n + (c.dismissed ? 0 : c.availableQuantity), 0);
                        return eligible < group.remainingNeed && <p className="text-xs font-semibold text-amber-800">
                          Shortage across eligible depots · {group.remainingNeed - eligible} {group.itemType}
                        </p>;
                      })()}
                      {group.remainingNeed === 0 ? (
                        <div className="flex items-center gap-2 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#16845C]">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          All required {group.itemType} for this shelter are already allocated.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {!group.candidates.length && <p>No active depot has this item in stock.</p>}
                          {group.candidates.map((cand, idx) => {
                            const key = `${group.itemType}-${cand.collectionPointId}`;
                            const qtyVal = customQty[key] ?? cand.recommendedQuantity;
                            return (
                              <div
                                key={key}
                                className={`rounded-lg border p-4 transition-colors ${
                                  idx === 0
                                    ? 'border-[#1762B5]/40 bg-[#EFF6FF]/35'
                                    : 'border-[#DCE5EE] bg-white'
                                }`}
                              >
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <MapPin className="h-3.5 w-3.5 text-[#1762B5]" />
                                      <span className="text-sm font-semibold text-[#102A43]">
                                        {cand.collectionPointName}
                                      </span>
                                      {idx === 0 && <Badge tone="blue">Top Match</Badge>}
                                      {cand.matchScore > 0 && (
                                        <Badge tone="ice">Score {cand.matchScore}/100</Badge>
                                      )}
                                    </div>
                                    <p className="mt-1 flex items-start gap-1.5 text-xs text-[#475569]">
                                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                                      <span>{cand.matchReason}</span>
                                    </p>
                                    <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-[#64748B]">
                                      <span>Distance: <strong className="text-[#102A43]">{cand.distanceKm == null ? 'Unknown' : cand.distanceKm + ' km'}</strong></span>
                                      <span>Available: <strong className="text-[#16845C]">{cand.availableQuantity}</strong></span>
                                      <span>Reserved: <strong className="text-[#102A43]">{cand.reservedQuantity}</strong></span>
                                      <span>Hours: {cand.openHours}</span>
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2">
                                    <input
                                      type="number"
                                      min={1}
                                      max={cand.recommendedQuantity}
                                      value={qtyVal}
                                      onChange={(e) =>
                                        setCustomQty((prev) => ({
                                          ...prev,
                                          [key]: Math.max(0, Number(e.target.value)),
                                        }))
                                      }
                                      aria-label={`Quantity to allocate from ${cand.collectionPointName}`}
                                      className="h-8 w-16 rounded-md border border-[#DCE5EE] bg-white px-2 text-center text-xs font-medium tabular-nums text-[#102A43]"
                                    />
                                    <Button
                                      size="sm"
                                      disabled={!!cand.dismissed || !!approvingKey || cand.availableQuantity === 0}
                                      loading={approvingKey === key}
                                      onClick={() => handleApprove(group.itemType, cand, qtyVal)}
                                    >
                                      Approve & Reserve
                                    </Button>
                                    <Button size="sm" variant="outline" disabled={!!approvingKey} onClick={() => review(cand)}>
                                      {cand.dismissed ? 'Restore match' : 'Reject match'}
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>

              {/* Recent Approved Allocations */}
              <Card>
                <CardHeader>
                  <CardTitle>Allocation history</CardTitle>
                  <CardDescription>All approved and pending records</CardDescription>
                </CardHeader>
                {data.allocations.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      title="No allocations yet"
                      description="Approve a recommendation above to reserve stock and dispatch a pickup."
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#DCE5EE] bg-[#F5F8FC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        <tr>
                          <th className="px-5 py-2.5">Shelter</th>
                          <th className="px-3 py-2.5">Depot</th>
                          <th className="px-3 py-2.5">Supplies</th>
                          <th className="px-3 py-2.5">Approver</th>
                          <th className="px-5 py-2.5 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {data.allocations.map((a) => (
                          <tr key={a.id} className="hover:bg-[#F5F8FC]/60">
                            <td className="px-5 py-3 font-medium text-[#102A43]">{a.shelterName}</td>
                            <td className="px-3 py-3 text-[#475569]">{a.collectionPointName}</td>
                            <td className="px-3 py-3 capitalize tabular-nums text-[#102A43]">
                              {a.quantity} {a.itemType}
                            </td>
                            <td className="px-3 py-3 text-[#64748B]">
                              {a.approvedBy || 'Awaiting admin'}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <StatusBadge status={a.status} />
                              {a.status === 'proposed' && <Button size="sm" variant="outline" onClick={async () => {
                                try {
                                  await api.rejectAllocation(a.id);
                                  await invalidate();
                                } catch (e) {
                                  toast({ title: e instanceof Error ? e.message : 'Rejection failed', variant: 'error' });
                                }
                              }}>Reject</Button>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
