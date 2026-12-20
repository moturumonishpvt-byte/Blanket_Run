import React, { useState } from 'react';
import { HeartHandshake, PackageCheck, Plus } from 'lucide-react';
import { useDonorData, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/Badge';
import { Input, Label, Select, Textarea } from '../components/ui/FormControls';
import { ErrorState, PageHeader, Skeleton, StatCard } from '../components/ui/Feedback';
import { formatDateTime } from '../lib/utils';

export function DonorDashboardPage() {
  const { data, isLoading, error, refetch } = useDonorData();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const [cpId, setCpId] = useState('');
  const [itemType, setItemType] = useState<'blankets' | 'jackets'>('blankets');
  const [qty, setQty] = useState('12');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load donor portal." onRetry={() => refetch()} />;
  }

  const totalDonated = data.donations.reduce((s, d) => s + d.quantity, 0);
  const blankets = data.donations.reduce((s, d) => s + (d.itemType === 'blankets' ? d.quantity : 0), 0);
  const jackets = data.donations.reduce((s, d) => s + (d.itemType === 'jackets' ? d.quantity : 0), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const quantity = Number(qty);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      toast({ title: 'Enter a positive donation quantity', variant: 'warning' });
      return;
    }
    setBusy(true);
    try {
      await api.createDonation({
        donorName: actor.name,
        donorOrg: 'Donor Portal',
        collectionPointId: cpId || data.collectionPoints[0]?.id || '',
        itemType,
        quantity,
        notes: notes.trim(),
      });
      await invalidate();
      setNotes('');
      setQty('12');
      toast({
        title: 'Donation registered',
        description: `${quantity} ${itemType} added to depot inventory.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Submission failed',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Donor Dashboard"
        subtitle="Register winter supplies to a collection point and review your receipts. Inventory is pooled at each depot."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total Units Registered" value={totalDonated} icon={HeartHandshake} accent="blue" />
        <StatCard label="Blankets Registered" value={blankets} icon={PackageCheck} accent="navy" />
        <StatCard label="Jackets Registered" value={jackets} icon={PackageCheck} accent="success" />
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader>
            <div>
              <CardTitle>Register a donation</CardTitle>
              <CardDescription>Drop-off immediately updates depot stock</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label>Collection Point</Label>
                <Select required value={cpId || data.collectionPoints[0]?.id || ''} onChange={(e) => setCpId(e.target.value)}>
                  {data.collectionPoints.map((cp) => (
                    <option key={cp.id} value={cp.id}>{cp.name}</option>
                  ))}
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Item Type</Label>
                  <Select
                    value={itemType}
                    onChange={(e) => setItemType(e.target.value as 'blankets' | 'jackets')}
                  >
                    <option value="blankets">Blankets</option>
                    <option value="jackets">Jackets</option>
                  </Select>
                </div>
                <div>
                  <Label>Quantity</Label>
                  <Input
                    type="number"
                    min={1}
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <Label>Notes</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Condition, sizing, packaging notes..."
                />
              </div>
               {!data.collectionPoints.length && <p>No active collection points yet.</p>}
              <Button disabled={!data.collectionPoints.length} type="submit" className="w-full" loading={busy}>
                <Plus className="h-4 w-4" />
                Register Donation
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-8">
          <CardHeader>
            <div>
              <CardTitle>Donation records</CardTitle>
              <CardDescription>New receipts are assigned oldest first within each depot and item type.</CardDescription>
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#DCE5EE] bg-[#F5F8FC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-5 py-2.5">Donor</th>
                  <th className="px-3 py-2.5">Collection Point</th>
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-3 py-2.5 text-right">Notes</th>
                  <th className="px-3 py-2.5">Logged</th>
                  <th className="px-5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                 {!data.donations.length && <tr><td colSpan={6} className="p-4">No donations registered yet.</td></tr>}
                {data.donations.map((d) => (
                  <tr key={d.id} className="hover:bg-[#F5F8FC]/60">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-[#102A43]">{d.donorName}</div>
                      <div className="text-[10px] text-[#64748B]">{d.donorOrg}</div>
                    </td>
                    <td className="px-3 py-3 text-[#475569]">{d.collectionPointName}</td>
                    <td className="px-3 py-3 capitalize tabular-nums text-[#102A43]">
                      {d.quantity} {d.itemType}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-[#475569]">
                      {d.notes || '—'}
                    </td>
                    <td className="px-3 py-3 text-[#64748B]">{formatDateTime(d.createdAt)}</td>
                    <td className="px-5 py-3 text-right">
                      <StatusBadge status={d.status} />
                      <div className="mt-1 text-xs">{d.tracked ?
                        <>{d.allocatedQuantity - d.deliveredQuantity} reserved · {d.deliveredQuantity} delivered
                          {!!d.adjustedQuantity && <span> · {d.adjustedQuantity} adjusted out</span>}</> : 'Legacy receipt · attribution unavailable'}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
