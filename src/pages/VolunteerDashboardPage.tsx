import { useState } from 'react';
import { ArrowRight, CheckCircle2, MapPin, PackageCheck, Truck } from 'lucide-react';
import { useVolunteerData, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/Badge';
import { EmptyState, ErrorState, PageHeader, Skeleton, StatCard } from '../components/ui/Feedback';
import { formatDateTime } from '../lib/utils';

export function VolunteerDashboardPage() {
  const { data, isLoading, error, refetch } = useVolunteerData();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const [tab, setTab] = useState<'available' | 'mine' | 'history'>('available');
  const [busyId, setBusyId] = useState<string | null>(null);

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load volunteer portal." onRetry={() => refetch()} />;
  }

  const myId = actor.sub;
  const available = data.pickupTasks.filter((t) => t.status === 'open');
  const mine = data.pickupTasks.filter(
    (t) => t.claimedById === myId && (t.status === 'claimed' || t.status === 'collected')
  );
  const history = data.pickupTasks.filter((t) => t.status === 'delivered');

  const activeList = tab === 'available' ? available : tab === 'mine' ? mine : history;

  const handleAction = async (id: string, kind: 'claim' | 'collect' | 'deliver', version?: number) => {
    setBusyId(id);
    try {
      if (kind === 'claim') {
        await api.claimPickup(id, {
          volunteerId: myId,
          volunteerName: actor.name,
          expectedVersion: version,
        });
        setTab('mine');
        toast({ title: 'Task claimed! Moved to My Claimed Tasks.', variant: 'success' });
      } else if (kind === 'collect') {
        await api.collectPickup(id, { actorName: actor.name, expectedVersion: version });
        toast({ title: 'Collection confirmed', variant: 'success' });
      } else {
        await api.deliverPickup(id, { actorName: actor.name });
        setTab('history');
        toast({ title: 'Delivery verified & completed', variant: 'success' });
      }
      await invalidate();
    } catch (err) {
      toast({
        title: err instanceof ApiError && err.status === 409 ? 'Task conflict' : 'Action failed',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
      await invalidate();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Volunteer Dashboard"
        subtitle={`Signed in as ${actor.name} — claim pickup runs, confirm loading, and verify shelter hand-off.`}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Available Tasks" value={available.length} icon={Truck} accent="blue" />
        <StatCard label="My Active Runs" value={mine.length} icon={PackageCheck} accent="warning" />
        <StatCard label="Completed Deliveries" value={history.length} icon={CheckCircle2} accent="success" />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#DCE5EE] pb-3">
        {[
          { id: 'available' as const, label: `Available (${available.length})` },
          { id: 'mine' as const, label: `My Claimed Tasks (${mine.length})` },
          { id: 'history' as const, label: `Task History (${history.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === t.id
                ? 'bg-[#102A43] text-white'
                : 'border border-[#DCE5EE] bg-white text-[#475569] hover:bg-[#F5F8FC]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeList.length === 0 ? (
        <EmptyState
          title="No tasks in this view"
          description="Check another tab or wait for an operations admin to approve a new allocation."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {activeList.map((task) => (
            <Card key={task.id}>
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <span>{task.collectionPointName}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                    <span>{task.shelterName}</span>
                  </CardTitle>
                  <CardDescription>{task.scheduledWindow}</CardDescription>
                </div>
                <StatusBadge status={task.status} />
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex items-center justify-between rounded-md border border-[#DCE5EE] bg-[#F5F8FC] px-3 py-2">
                  <span className="flex items-center gap-1.5 text-[#64748B]">
                    <MapPin className="h-3.5 w-3.5 text-[#1762B5]" />
                    Load quantity
                  </span>
                  <span className="font-semibold capitalize text-[#102A43]">
                    {task.quantity} {task.itemType}
                  </span>
                </div>
                <p className="text-[#64748B]">{task.notes}</p>
                <ol aria-label="Pickup timeline" className="space-y-1 text-[#475569]">
                  {([['Created', task.createdAt], ['Claimed', task.claimedAt], ['Collected', task.collectedAt],
                    ['Delivered', task.deliveredAt]] as const).map(([step, time]) =>
                      <li className="flex flex-wrap justify-between gap-1" key={step}>
                        <span>{step}</span><span>{time ? formatDateTime(time) : 'Pending'}</span>
                      </li>)}
                </ol>
                <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-3">
                  <span className="min-w-0 break-all text-[11px] text-[#64748B]">
                    {task.deliveredAt
                      ? `Delivered ${formatDateTime(task.deliveredAt)}`
                      : `Task ${task.id}`}
                  </span>
                  {task.status === 'open' && (
                    <Button
                      size="sm"
                      loading={busyId === task.id}
                      onClick={() => handleAction(task.id, 'claim', task.version)}
                    >
                      Claim Pickup
                    </Button>
                  )}
                  {task.status === 'claimed' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busyId === task.id}
                      onClick={() => handleAction(task.id, 'collect', task.version)}
                    >
                      Confirm Collection
                    </Button>
                  )}
                  {task.status === 'collected' && (
                    <Button
                      size="sm"
                      variant="success"
                      loading={busyId === task.id}
                      onClick={() => handleAction(task.id, 'deliver')}
                    >
                      Confirm Delivery
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
