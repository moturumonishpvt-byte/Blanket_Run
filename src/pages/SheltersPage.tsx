import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Edit3, LayoutGrid, Plus, Scale, Table2 } from 'lucide-react';
import { useAppState, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge, UrgencyBadge } from '../components/ui/Badge';
import { Input, Label, Select, Textarea } from '../components/ui/FormControls';
import { Modal } from '../components/ui/Overlay';
import { ErrorState, PageHeader, Skeleton } from '../components/ui/Feedback';
import type { ShelterRequest, UrgencyLevel } from '../types';

export function SheltersPage() {
  const { data, isLoading, error, refetch } = useAppState();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [urgencyFilter, setUrgencyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ShelterRequest | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    shelterName: '',
    location: '',
    district: 'Central',
    contactName: '',
    blanketsNeeded: '15',
    jacketsNeeded: '8',
    urgency: 'high' as UrgencyLevel,
    notes: '',
  });

  const [editForm, setEditForm] = useState({
    blanketsNeeded: '0',
    jacketsNeeded: '0',
    urgency: 'high' as UrgencyLevel,
    notes: '',
  });

  const filtered = useMemo(() => {
    return (data?.shelterRequests || []).filter((r) => {
      if (urgencyFilter !== 'all' && r.urgency !== urgencyFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      return true;
    });
  }, [data?.shelterRequests, urgencyFilter, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createShelterRequest({
        shelterName: form.shelterName,
        location: form.location,
        district: form.district,
        contactName: form.contactName || actor.name,
        blanketsNeeded: Number(form.blanketsNeeded),
        jacketsNeeded: Number(form.jacketsNeeded),
        urgency: form.urgency,
        notes: form.notes,
      });
      await invalidate();
      setCreateOpen(false);
      setForm({
        shelterName: '',
        location: '',
        district: 'Central',
        contactName: '',
        blanketsNeeded: '15',
        jacketsNeeded: '8',
        urgency: 'high',
        notes: '',
      });
      toast({ title: 'Shelter request created', variant: 'success' });
    } catch (err) {
      toast({
        title: 'Could not create request',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (reqItem: ShelterRequest) => {
    setEditTarget(reqItem);
    setEditForm({
      blanketsNeeded: String(reqItem.blanketsNeeded),
      jacketsNeeded: String(reqItem.jacketsNeeded),
      urgency: reqItem.urgency,
      notes: reqItem.notes,
    });
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSubmitting(true);
    try {
      const res = await api.updateShelterRequest(editTarget.id, {
        expectedVersion: editTarget.version,
        blanketsNeeded: Number(editForm.blanketsNeeded),
        jacketsNeeded: Number(editForm.jacketsNeeded),
        urgency: editForm.urgency,
        notes: editForm.notes,
        actorName: actor.name,
        actorRole: actor.role,
      });
      await invalidate();
      setEditTarget(null);
      if (res.reconciliations.length > 0) {
        toast({
          title: 'Requirement change flagged for reconciliation',
          description:
            'Updated demand is below existing allocation. Review excess stock on the Reconciliation screen.',
          variant: 'warning',
        });
      } else {
        toast({ title: 'Shelter request updated', variant: 'success' });
      }
    } catch (err) {
      toast({
        title: 'Update failed',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) {
    return <Skeleton className="h-96 w-full" />;
  }
  if (error || !data) {
    return <ErrorState message="Could not load shelter requests." onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shelter Requests"
        subtitle="Track winter supply demand, urgency, remaining gaps, and requirement changes."
        actions={
          <>
            <div className="inline-flex rounded-md border border-[#DCE5EE] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  viewMode === 'table'
                    ? 'bg-[#EFF6FF] text-[#1762B5]'
                    : 'text-[#64748B] hover:text-[#102A43]'
                }`}
              >
                <Table2 className="mr-1 inline h-3.5 w-3.5" />
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  viewMode === 'cards'
                    ? 'bg-[#EFF6FF] text-[#1762B5]'
                    : 'text-[#64748B] hover:text-[#102A43]'
                }`}
              >
                <LayoutGrid className="mr-1 inline h-3.5 w-3.5" />
                Cards
              </button>
            </div>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Request
            </Button>
          </>
        }
      />

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={urgencyFilter}
          onChange={(e) => setUrgencyFilter(e.target.value)}
          className="w-44"
        >
          <option value="all">All urgencies</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </Select>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="w-52"
        >
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="partially_allocated">Partially Allocated</option>
          <option value="allocated">Allocated</option>
          <option value="reconciliation_needed">Needs Review</option>
          <option value="fulfilled">Fulfilled</option>
        </Select>
      </div>

      {viewMode === 'table' ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#DCE5EE] bg-[#F5F8FC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-5 py-3">Shelter</th>
                  <th className="px-3 py-3">Urgency</th>
                  <th className="px-3 py-3 text-right">Blankets Needed</th>
                  <th className="px-3 py-3 text-right">Jackets Needed</th>
                  <th className="px-3 py-3 text-right">Remaining Need</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7] text-xs">
                {filtered.map((s) => {
                  const bRem = Math.max(0, s.blanketsNeeded - s.blanketsAllocated);
                  const jRem = Math.max(0, s.jacketsNeeded - s.jacketsAllocated);
                  return (
                    <tr key={s.id} className="hover:bg-[#F5F8FC]/60">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#102A43]">{s.shelterName}</div>
                        <div className="text-[11px] text-[#64748B]">{s.location}</div>
                      </td>
                      <td className="px-3 py-3.5">
                        <UrgencyBadge urgency={s.urgency} />
                      </td>
                      <td className="px-3 py-3.5 text-right tabular-nums">
                        <span className="font-semibold text-[#102A43]">{s.blanketsNeeded}</span>
                        <span className="ml-1 text-[10px] text-[#64748B]">
                          ({s.blanketsAllocated} alloc)
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-right tabular-nums">
                        <span className="font-semibold text-[#102A43]">{s.jacketsNeeded}</span>
                        <span className="ml-1 text-[10px] text-[#64748B]">
                          ({s.jacketsAllocated} alloc)
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-right tabular-nums text-[#475569]">
                        {bRem}B / {jRem}J
                      </td>
                      <td className="px-3 py-3.5">
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {s.status === 'reconciliation_needed' ? (
                            <Link to="/app/reconciliation">
                              <Button size="sm" variant="danger">
                                <AlertTriangle className="h-3 w-3" />
                                Review Change
                              </Button>
                            </Link>
                          ) : (
                            <Link to={`/app/allocations?request=${s.id}`}>
                              <Button size="sm" variant="outline">
                                <Scale className="h-3 w-3" />
                                Allocate
                              </Button>
                            </Link>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => openEdit(s)}>
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((s) => {
            const bRem = Math.max(0, s.blanketsNeeded - s.blanketsAllocated);
            const jRem = Math.max(0, s.jacketsNeeded - s.jacketsAllocated);
            return (
              <Card key={s.id} className="flex flex-col justify-between">
                <CardContent className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#102A43]">{s.shelterName}</h3>
                      <p className="mt-0.5 text-xs text-[#64748B]">{s.location}</p>
                    </div>
                    <UrgencyBadge urgency={s.urgency} />
                  </div>
                  <div className="grid grid-cols-2 gap-3 rounded-md border border-[#DCE5EE] bg-[#F5F8FC]/60 p-3 text-xs">
                    <div>
                      <div className="text-[10px] uppercase text-[#64748B]">Blankets</div>
                      <div className="mt-0.5 text-base font-semibold tabular-nums text-[#102A43]">
                        {s.blanketsNeeded}
                      </div>
                      <div className="text-[10px] text-[#64748B]">{bRem} unallocated</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase text-[#64748B]">Jackets</div>
                      <div className="mt-0.5 text-base font-semibold tabular-nums text-[#102A43]">
                        {s.jacketsNeeded}
                      </div>
                      <div className="text-[10px] text-[#64748B]">{jRem} unallocated</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <StatusBadge status={s.status} />
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(s)}>
                        Edit
                      </Button>
                      <Link
                        to={
                          s.status === 'reconciliation_needed'
                            ? '/app/reconciliation'
                            : `/app/allocations?request=${s.id}`
                        }
                      >
                        <Button size="sm" variant="outline">
                          {s.status === 'reconciliation_needed' ? 'Review' : 'Match'}
                        </Button>
                      </Link>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Shelter Relief Request"
        description="Published immediately to the allocation engine and admin dashboard."
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} loading={submitting}>Submit Request</Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <Label>Shelter Name *</Label>
            <Input
              value={form.shelterName}
              onChange={(e) => setForm({ ...form, shelterName: e.target.value })}
              placeholder="e.g., Harbor View Night Shelter"
              required
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Address / Location *</Label>
              <Input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Street, area"
                required
              />
            </div>
            <div>
              <Label>District</Label>
              <Select
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
              >
                <option value="Central">Central</option>
                <option value="North">North</option>
                <option value="East">East</option>
                <option value="West">West</option>
              </Select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label>Blankets Needed</Label>
              <Input
                type="number"
                min={0}
                value={form.blanketsNeeded}
                onChange={(e) => setForm({ ...form, blanketsNeeded: e.target.value })}
              />
            </div>
            <div>
              <Label>Jackets Needed</Label>
              <Input
                type="number"
                min={0}
                value={form.jacketsNeeded}
                onChange={(e) => setForm({ ...form, jacketsNeeded: e.target.value })}
              />
            </div>
            <div>
              <Label>Urgency</Label>
              <Select
                value={form.urgency}
                onChange={(e) => setForm({ ...form, urgency: e.target.value as UrgencyLevel })}
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </Select>
            </div>
          </div>
          <div>
            <Label>Operational Notes</Label>
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Occupancy spike, vulnerable residents, access instructions..."
            />
          </div>
        </form>
      </Modal>

      {/* Edit Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Shelter Requirement"
        description={
          editTarget
            ? `${editTarget.shelterName} — Reducing need below allocated stock triggers automatic reconciliation.`
            : ''
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button onClick={handleEdit} loading={submitting}>Save Changes</Button>
          </>
        }
      >
        <form onSubmit={handleEdit} className="space-y-4">
          {editTarget && (
            <div className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC] px-3 py-2 text-xs text-[#475569]">
              Currently allocated: <strong>{editTarget.blanketsAllocated} blankets</strong> (
              {editTarget.blanketsDelivered} delivered),{' '}
              <strong>{editTarget.jacketsAllocated} jackets</strong> (
              {editTarget.jacketsDelivered} delivered).
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label>Blankets Needed</Label>
              <Input
                type="number"
                min={0}
                value={editForm.blanketsNeeded}
                onChange={(e) => setEditForm({ ...editForm, blanketsNeeded: e.target.value })}
              />
            </div>
            <div>
              <Label>Jackets Needed</Label>
              <Input
                type="number"
                min={0}
                value={editForm.jacketsNeeded}
                onChange={(e) => setEditForm({ ...editForm, jacketsNeeded: e.target.value })}
              />
            </div>
            <div>
              <Label>Urgency</Label>
              <Select
                value={editForm.urgency}
                onChange={(e) =>
                  setEditForm({ ...editForm, urgency: e.target.value as UrgencyLevel })
                }
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </Select>
            </div>
          </div>
          <div>
            <Label>Reason / Notes</Label>
            <Textarea
              value={editForm.notes}
              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
