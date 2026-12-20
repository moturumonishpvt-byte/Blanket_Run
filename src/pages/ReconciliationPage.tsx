import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  GitCompare,
  RefreshCcw,
  ShieldCheck,
} from 'lucide-react';
import { useAppState, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/Badge';
import { Select } from '../components/ui/FormControls';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui/Feedback';
import { formatDateTime } from '../lib/utils';
import type { Reconciliation } from '../types';

export function ReconciliationPage() {
  const { data, isLoading, error, refetch } = useAppState();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const [targetShelter, setTargetShelter] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleRelease = async (rec: Reconciliation) => {
    setBusyId(`rel-${rec.id}`);
    try {
      await api.releaseReconciliation(rec.id, { actorName: actor.name });
      await invalidate();
      toast({
        title: 'Excess stock released to depot inventory',
        description: `Completed deliveries (${rec.completedQuantity} units) were preserved untouched.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Could not release stock',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReallocate = async (rec: Reconciliation) => {
    const destId = targetShelter[rec.id];
    if (!destId) {
      toast({ title: 'Select a target shelter to reallocate to', variant: 'warning' });
      return;
    }
    setBusyId(`ra-${rec.id}`);
    try {
      await api.reallocateReconciliation(rec.id, {
        targetShelterRequestId: destId,
        actorName: actor.name,
      });
      await invalidate();
      toast({
        title: 'Excess stock reallocated',
        description: 'A new pickup task has been queued for the destination shelter.',
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Reallocation failed',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleNotify = async (rec: Reconciliation) => {
    setBusyId(`ntf-${rec.id}`);
    try {
      await api.notifyReconciliation(rec.id);
      await invalidate();
      toast({
        title: 'Affected volunteers notified',
        description: 'Alert added to notifications and activity log.',
        variant: 'info',
      });
    } catch {
      toast({ title: 'Failed to notify volunteers', variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load reconciliation records." onRetry={() => refetch()} />;
  }

  const candidateShelters = data.shelterRequests.filter((s) => s.status !== 'fulfilled');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Requirement Change Reconciliation"
        subtitle="Safely resolve excess allocations when shelter demand decreases. Completed deliveries are never cancelled automatically."
      />

      <div className="flex items-start gap-2.5 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#065F46]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#16845C]" />
        <span>
          <strong>Integrity Guarantee:</strong> Release and reallocation actions apply strictly to
          uncommitted excess quantities. Already-delivered units remain finalized in shelter totals
          and the audit log.
        </span>
      </div>

      {data.reconciliations.length === 0 ? (
        <EmptyState
          icon={GitCompare}
          title="No requirement changes to reconcile"
          description="When a shelter edits its request below currently allocated stock, a reconciliation record automatically appears here."
        />
      ) : (
        <div className="space-y-4">
          {data.reconciliations.map((rec) => {
            const excess = Math.min(rec.excessAllocation, rec.existingAllocation - rec.completedQuantity);
            const otherShelters = candidateShelters.filter(s => s.id !== rec.shelterRequestId &&
              s[`${rec.itemType}Needed`] - s[`${rec.itemType}Allocated`] >= excess);
            const affectedTasks = data.pickupTasks.filter((t) =>
              rec.affectedTaskIds.includes(t.id)
            );
            const onSite = affectedTasks.filter(t => t.status === 'open' || t.status === 'claimed')
              .reduce((sum, t) => sum + t.quantity, 0);
            const blocked = onSite < excess || excess <= 0;
            return (
              <Card key={rec.id} className={rec.status === 'pending' ? 'border-[#FECACA]' : ''}>
                <CardHeader>
                  <div className="flex items-start gap-3">
                    {rec.status === 'pending' ? (
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D64545]" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#16845C]" />
                    )}
                    <div>
                      <CardTitle>
                        {rec.shelterName} — {rec.itemType.charAt(0).toUpperCase() + rec.itemType.slice(1)}
                      </CardTitle>
                      <CardDescription>
                        Detected {formatDateTime(rec.createdAt)} · Record {rec.id}
                      </CardDescription>
                    </div>
                  </div>
                  <StatusBadge status={rec.status} />
                </CardHeader>

                <CardContent className="space-y-5">
                  {/* Comparison Grid */}
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                    {[
                      { label: 'Original Req.', value: rec.originalRequirement, cls: 'text-[#64748B]' },
                      { label: 'Updated Req.', value: rec.updatedRequirement, cls: 'text-[#1762B5]' },
                      { label: 'Existing Alloc.', value: rec.existingAllocation, cls: 'text-[#102A43]' },
                      { label: 'Completed', value: rec.completedQuantity, cls: 'text-[#16845C]' },
                      { label: 'Remaining Need', value: rec.remainingNeeded, cls: 'text-[#102A43]' },
                      { label: 'Excess Allocation', value: rec.excessAllocation, cls: 'text-[#D64545]' },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC]/60 p-3"
                      >
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                          {stat.label}
                        </div>
                        <div className={`mt-1 text-2xl font-semibold tabular-nums ${stat.cls}`}>
                          {stat.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Affected Tasks */}
                  <div className="rounded-md border border-[#DCE5EE] bg-white p-4">
                    <div className="mb-2 text-xs font-semibold text-[#102A43]">
                      Affected Pickup Tasks ({affectedTasks.length})
                    </div>
                    {affectedTasks.length === 0 ? (
                      <p className="text-xs text-[#64748B]">No open pickup tasks affected.</p>
                    ) : (
                      <div className="space-y-2">
                        {affectedTasks.map((t) => (
                          <div
                            key={t.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#EDF2F7] bg-[#F5F8FC]/50 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] text-[#64748B]">{t.id}</span>
                              <span className="font-medium text-[#102A43]">
                                {t.collectionPointName}
                              </span>
                              <ArrowRight className="h-3 w-3 text-[#94A3B8]" />
                              <span>{t.shelterName}</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-semibold tabular-nums">
                                {t.quantity} {t.itemType}
                              </span>
                              <StatusBadge status={t.status} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {blocked && rec.status === 'pending' && <p>Insufficient uncollected stock. Confirm custody with dispatch before proceeding.</p>}
                  {rec.status === 'resolved' ? (
                    <div className="rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#065F46]">
                      <strong>Resolved by {rec.resolvedBy}:</strong> {rec.resolutionNotes}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3 border-t border-[#EDF2F7] pt-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={busyId === `rel-${rec.id}`}
                          disabled={blocked}
                          onClick={() => handleRelease(rec)}
                        >
                          <RefreshCcw className="h-3.5 w-3.5" />
                          Release Excess Stock ({excess})
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          loading={busyId === `ntf-${rec.id}`}
                          disabled={!affectedTasks.some(t => t.status === 'claimed' || t.status === 'collected')}
                          onClick={() => handleNotify(rec)}
                        >
                          <Bell className="h-3.5 w-3.5" />
                          Notify Volunteers
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          value={targetShelter[rec.id] || ''}
                          onChange={(e) =>
                            setTargetShelter((prev) => ({ ...prev, [rec.id]: e.target.value }))
                          }
                          className="h-8 w-56 text-xs"
                        >
                          <option value="">Reallocate excess to…</option>
                          {otherShelters.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.shelterName} ({s.urgency})
                            </option>
                          ))}
                        </Select>
                        <Button
                          size="sm"
                          loading={busyId === `ra-${rec.id}`}
                          disabled={blocked || !targetShelter[rec.id]}
                          onClick={() => handleReallocate(rec)}
                        >
                          Reallocate
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
