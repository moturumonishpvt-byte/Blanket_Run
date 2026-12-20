import React, { useMemo, useState } from 'react';
import { History, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useAppState, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input, Label, Select, Textarea } from '../components/ui/FormControls';
import { Drawer, Modal } from '../components/ui/Overlay';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui/Feedback';
import { formatDateTime, formatRelativeTime } from '../lib/utils';
import type { InventoryRecord } from '../types';

export function InventoryPage() {
  const { data, isLoading, error, refetch } = useAppState();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const [search, setSearch] = useState('');
  const [cpFilter, setCpFilter] = useState('all');
  const [itemFilter, setItemFilter] = useState('all');
  const [availFilter, setAvailFilter] = useState('all');

  const [donationOpen, setDonationOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<InventoryRecord | null>(null);
  const [historyTarget, setHistoryTarget] = useState<InventoryRecord | null>(null);

  const [donorName, setDonorName] = useState('');
  const [donorOrg, setDonorOrg] = useState('');
  const [donationCpId, setDonationCpId] = useState('');
  const [donationItem, setDonationItem] = useState<'blankets' | 'jackets'>('blankets');
  const [donationQty, setDonationQty] = useState('10');
  const [donationNotes, setDonationNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [adjustDelta, setAdjustDelta] = useState('0');
  const [adjustReason, setAdjustReason] = useState('');

  const filtered = useMemo(() => {
    return (data?.inventory || []).filter((row) => {
      if (cpFilter !== 'all' && row.collectionPointId !== cpFilter) return false;
      if (itemFilter !== 'all' && row.itemType !== itemFilter) return false;
      if (availFilter === 'low' && row.availableQuantity > 15) return false;
      if (availFilter === 'healthy' && row.availableQuantity <= 15) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          row.collectionPointName.toLowerCase().includes(q) ||
          row.itemType.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data?.inventory, cpFilter, itemFilter, availFilter, search]);

  const handleAddDonation = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(donationQty);
    if (!donorName.trim() || !Number.isFinite(qty) || qty <= 0) {
      toast({ title: 'Enter a donor name and positive quantity', variant: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      await api.createDonation({
        donorName: donorName.trim(),
        donorOrg: donorOrg.trim() || undefined,
        collectionPointId: donationCpId || data?.collectionPoints[0]?.id || '',
        itemType: donationItem,
        quantity: qty,
        notes: donationNotes.trim(),
      });
      await invalidate();
      setDonationOpen(false);
      setDonorName('');
      setDonorOrg('');
      setDonationQty('10');
      setDonationNotes('');
      toast({
        title: 'Donation registered & inventory updated',
        description: `Added ${qty} ${donationItem} to available depot stock.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Could not register donation',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdjustInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const delta = Number(adjustDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      toast({ title: 'Enter a non-zero quantity adjustment', variant: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      await api.adjustInventory({
        inventoryId: adjustTarget.id,
        delta,
        reason: adjustReason.trim() || 'Manual inventory verification',
        actorName: actor.name,
      });
      await invalidate();
      setAdjustTarget(null);
      setAdjustDelta('0');
      setAdjustReason('');
      toast({ title: 'Inventory updated', variant: 'success' });
    } catch (err) {
      toast({
        title: 'Adjustment blocked',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const historyEntries = useMemo(() => {
    if (!historyTarget || !data) return [];
    return data.activityLog.filter(
      (a) =>
        a.entityId === historyTarget.id ||
        a.summary.toLowerCase().includes(historyTarget.collectionPointName.toLowerCase())
    );
  }, [historyTarget, data]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Could not load inventory.'}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Management"
        subtitle="Track on-hand, available, reserved, and verified delivered stock per collection point."
        actions={
          <Button onClick={() => setDonationOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Donation
          </Button>
        }
      />

      {/* Filter Bar */}
      <Card>
        <CardContent className="grid gap-3 py-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search depot or item..."
              className="pl-9"
            />
          </div>
          <Select value={cpFilter} onChange={(e) => setCpFilter(e.target.value)}>
            <option value="all">All collection points</option>
            {data.collectionPoints.map((cp) => (
              <option key={cp.id} value={cp.id}>{cp.name}</option>
            ))}
          </Select>
          <Select value={itemFilter} onChange={(e) => setItemFilter(e.target.value)}>
            <option value="all">All item types</option>
            <option value="blankets">Blankets</option>
            <option value="jackets">Jackets</option>
          </Select>
          <Select value={availFilter} onChange={(e) => setAvailFilter(e.target.value)}>
            <option value="all">All availability levels</option>
            <option value="low">Low stock (≤ 15 available)</option>
            <option value="healthy">Healthy stock (&gt; 15 available)</option>
          </Select>
        </CardContent>
      </Card>

      {/* Inventory Table */}
      <Card>
        <CardHeader>
          <CardTitle>Depot inventory ledger ({filtered.length})</CardTitle>
          <span className="text-xs text-[#64748B]">
            Total On-Hand = Available + Reserved (Delivered tracked separately)
          </span>
        </CardHeader>
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching inventory records"
              description="Try clearing your search or filters to view all collection-point stock."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch('');
                    setCpFilter('all');
                    setItemFilter('all');
                    setAvailFilter('all');
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#DCE5EE] bg-[#F5F8FC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-5 py-3">Collection Point</th>
                  <th className="px-3 py-3">Item Type</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3 text-right">Available</th>
                  <th className="px-3 py-3 text-right">Reserved</th>
                  <th className="px-3 py-3">Stock Status</th>
                  <th className="px-3 py-3">Last Updated</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7] text-xs">
                {filtered.map((row) => {
                  const pctAvail = row.totalQuantity
                    ? Math.round((row.availableQuantity / row.totalQuantity) * 100)
                    : 0;
                  return (
                    <tr key={row.id} className="hover:bg-[#F5F8FC]/60">
                      <td className="px-5 py-3.5 font-medium text-[#102A43]">
                        {row.collectionPointName}
                      </td>
                      <td className="px-3 py-3.5 capitalize text-[#475569]">{row.itemType}</td>
                      <td className="px-3 py-3.5 text-right font-medium tabular-nums text-[#102A43]">
                        {row.totalQuantity}
                      </td>
                      <td className="px-3 py-3.5 text-right font-semibold tabular-nums text-[#16845C]">
                        {row.availableQuantity}
                      </td>
                      <td className="px-3 py-3.5 text-right font-medium tabular-nums text-[#1762B5]">
                        {row.reservedQuantity}
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#E2E8F0]">
                            <div
                              className="h-full rounded-full bg-[#1762B5]"
                              style={{ width: `${pctAvail}%` }}
                            />
                          </div>
                          {row.availableQuantity <= 15 ? (
                            <Badge tone="warning">Low</Badge>
                          ) : (
                            <Badge tone="success">Ready</Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-[#64748B]">
                        {formatRelativeTime(row.lastUpdated)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setAdjustTarget(row);
                              setAdjustDelta('5');
                            }}
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            Update
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setHistoryTarget(row)}
                            aria-label="View history"
                          >
                            <History className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add Donation Modal */}
      <Modal
        open={donationOpen}
        onClose={() => setDonationOpen(false)}
        title="Register Supply Donation"
        description="Creates a donation record and immediately updates available depot inventory."
        footer={
          <>
            <Button variant="outline" onClick={() => setDonationOpen(false)}>Cancel</Button>
            <Button onClick={handleAddDonation} loading={submitting}>Register Donation</Button>
          </>
        }
      >
        <form onSubmit={handleAddDonation} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="donorName">Donor Name *</Label>
              <Input
                id="donorName"
                value={donorName}
                onChange={(e) => setDonorName(e.target.value)}
                placeholder="e.g., Priya Nair"
                required
              />
            </div>
            <div>
              <Label htmlFor="donorOrg">Organization / Group</Label>
              <Input
                id="donorOrg"
                value={donorOrg}
                onChange={(e) => setDonorOrg(e.target.value)}
                placeholder="Optional"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="donationCp">Collection Point *</Label>
            <Select
              id="donationCp"
              required value={donationCpId || data?.collectionPoints[0]?.id || ''}
              onChange={(e) => setDonationCpId(e.target.value)}
            >
              {data.collectionPoints.map((cp) => (
                <option key={cp.id} value={cp.id}>{cp.name} ({cp.district})</option>
              ))}
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="donationItem">Item Type *</Label>
              <Select
                id="donationItem"
                value={donationItem}
                onChange={(e) => setDonationItem(e.target.value as 'blankets' | 'jackets')}
              >
                <option value="blankets">Blankets</option>
                <option value="jackets">Jackets</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="donationQty">Quantity *</Label>
              <Input
                id="donationQty"
                type="number"
                min={1}
                value={donationQty}
                onChange={(e) => setDonationQty(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <Label htmlFor="donationNotes">Condition / Notes</Label>
            <Textarea
              id="donationNotes"
              value={donationNotes}
              onChange={(e) => setDonationNotes(e.target.value)}
              placeholder="Clean, bagged, size range, drop-off timing..."
            />
          </div>
        </form>
      </Modal>

      {/* Update Inventory Modal */}
      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title="Update Inventory Count"
        description={
          adjustTarget
            ? `${adjustTarget.collectionPointName} — ${adjustTarget.itemType} (${adjustTarget.availableQuantity} available, ${adjustTarget.reservedQuantity} reserved)`
            : ''
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setAdjustTarget(null)}>Cancel</Button>
            <Button onClick={handleAdjustInventory} loading={submitting}>Apply Adjustment</Button>
          </>
        }
      >
        <form onSubmit={handleAdjustInventory} className="space-y-4">
          <div>
            <Label htmlFor="adjustDelta">Quantity Change (use negative for shrinkage/correction)</Label>
            <Input
              id="adjustDelta"
              type="number"
              value={adjustDelta}
              onChange={(e) => setAdjustDelta(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="adjustReason">Audit Reason</Label>
            <Textarea
              id="adjustReason"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="e.g., Physical cycle count reconciliation at depot"
            />
          </div>
        </form>
      </Modal>

      {/* History Drawer */}
      <Drawer
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title="Inventory History"
        description={
          historyTarget
            ? `${historyTarget.collectionPointName} · ${historyTarget.itemType}`
            : ''
        }
      >
        <div className="space-y-3">
          {historyEntries.length === 0 ? (
            <p className="text-xs text-[#64748B]">No recent logged events for this depot item.</p>
          ) : (
            historyEntries.map((act) => (
              <div key={act.id} className="rounded-md border border-[#DCE5EE] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#102A43]">{act.action}</span>
                  <span className="text-[10px] text-[#94A3B8]">
                    {formatDateTime(act.timestamp)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#475569]">{act.summary}</p>
                <p className="mt-1 text-[10px] text-[#94A3B8]">Actor: {act.actor}</p>
              </div>
            ))
          )}
        </div>
      </Drawer>
    </div>
  );
}
