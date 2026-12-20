import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  MapPin,
  PackageCheck,
  Truck,
  User,
} from 'lucide-react';
import { useAppState, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge, StatusBadge } from '../components/ui/Badge';
import { Select } from '../components/ui/FormControls';
import { Drawer } from '../components/ui/Overlay';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui/Feedback';
import { formatDateTime } from '../lib/utils';
import type { PickupTask } from '../types';

export function PickupsPage() {
  const { data, isLoading, error, refetch } = useAppState();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedTask, setSelectedTask] = useState<PickupTask | null>(null);
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const tasks = useMemo(() => {
    return (data?.pickupTasks || []).filter((t) => {
      if (statusFilter === 'all') return true;
      return t.status === statusFilter;
    });
  }, [data?.pickupTasks, statusFilter]);

  const handleClaim = async (task: PickupTask) => {
    setBusyId(task.id);
    setConflictBanner(null);
    try {
      await api.claimPickup(task.id, {
        volunteerId: actor.sub,
        volunteerName: actor.name,
        expectedVersion: task.version,
      });
      await invalidate();
      toast({
        title: 'Pickup task claimed',
        description: `${task.quantity} ${task.itemType} assigned to ${actor.name}.`,
        variant: 'success',
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictBanner(err.message);
        toast({ title: 'Claim conflict detected', description: err.message, variant: 'error' });
        await invalidate();
      } else {
        toast({
          title: 'Could not claim task',
          description: err instanceof Error ? err.message : 'Server error',
          variant: 'error',
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCollect = async (task: PickupTask) => {
    setBusyId(task.id);
    try {
      await api.collectPickup(task.id, { actorName: actor.name, expectedVersion: task.version });
      await invalidate();
      toast({ title: 'Collection confirmed', description: 'Task is now in transit.', variant: 'success' });
    } catch (err) {
      toast({
        title: 'Action failed',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeliver = async (task: PickupTask) => {
    setBusyId(task.id);
    try {
      await api.deliverPickup(task.id, { actorName: actor.name });
      await invalidate();
      setSelectedTask(null);
      toast({
        title: 'Delivery verified & recorded',
        description: `${task.quantity} ${task.itemType} marked delivered to ${task.shelterName}.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Delivery confirmation failed',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load pickup tasks." onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Volunteer Pickup Tasks"
        subtitle="Claim available pickups, confirm depot collection, and verify shelter delivery with conflict protection."
        actions={
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-44"
          >
            <option value="all">All statuses</option>
            <option value="open">Open</option>
            <option value="claimed">Claimed</option>
            <option value="collected">In Transit</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled</option>
          </Select>
        }
      />

      {conflictBanner && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D64545]" />
            <div>
              <strong>Task Claim Conflict:</strong> {conflictBanner}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setConflictBanner(null)}
            className="text-[11px] font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {tasks.length === 0 ? (
        <EmptyState
          title="No pickup tasks in this filter"
          description="Approved allocations automatically create pickup tasks here."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {tasks.map((task) => (
            <Card key={task.id} className="flex flex-col justify-between">
              <CardContent className="flex h-full flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[#64748B]">{task.id}</span>
                    <StatusBadge status={task.status} />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-xs text-[#64748B]">
                      <MapPin className="h-3.5 w-3.5 text-[#1762B5]" />
                      <span className="font-medium text-[#102A43]">{task.collectionPointName}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[#64748B]">
                      <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                      <span className="font-medium text-[#102A43]">{task.shelterName}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-md border border-[#DCE5EE] bg-[#F5F8FC] px-3 py-2 text-xs">
                    <span className="text-[#64748B]">Supplies</span>
                    <span className="font-semibold capitalize tabular-nums text-[#102A43]">
                      {task.quantity} {task.itemType}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-[#64748B]">
                    <User className="h-3.5 w-3.5" />
                    <span>
                      {task.claimedByName ? (
                        <>
                          Assigned to <strong className="text-[#102A43]">{task.claimedByName}</strong>
                        </>
                      ) : (
                        'Unclaimed — available now'
                      )}
                    </span>
                  </div>

                  {task.scheduledWindow && (
                    <Badge tone="neutral">{task.scheduledWindow}</Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-3">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedTask(task)}
                  >
                    View task
                  </Button>

                  <div className="flex items-center gap-1.5">
                    {task.status === 'open' && (
                      <Button
                        size="sm"
                        loading={busyId === task.id}
                        onClick={() => handleClaim(task)}
                      >
                        <Truck className="h-3.5 w-3.5" />
                        Claim Pickup
                      </Button>
                    )}
                    {task.status === 'claimed' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyId === task.id}
                        onClick={() => handleCollect(task)}
                      >
                        <PackageCheck className="h-3.5 w-3.5" />
                        Confirm Collection
                      </Button>
                    )}
                    {task.status === 'collected' && (
                      <Button
                        size="sm"
                        variant="success"
                        loading={busyId === task.id}
                        onClick={() => handleDeliver(task)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirm Delivery
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Task Details Drawer */}
      <Drawer
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        title={selectedTask ? `Pickup Task ${selectedTask.id}` : ''}
        description={selectedTask?.scheduledWindow}
      >
        {selectedTask && (
          <div className="space-y-5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#64748B]">Current Status</span>
              <StatusBadge status={selectedTask.status} />
            </div>
            <div className="space-y-3 rounded-lg border border-[#DCE5EE] bg-[#F5F8FC] p-4">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#64748B]">
                  Collection Point
                </div>
                <div className="mt-0.5 text-sm font-semibold text-[#102A43]">
                  {selectedTask.collectionPointName}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#64748B]">
                  Destination Shelter
                </div>
                <div className="mt-0.5 text-sm font-semibold text-[#102A43]">
                  {selectedTask.shelterName}
                </div>
              </div>
              <div className="flex justify-between border-t border-[#DCE5EE] pt-2.5">
                <span className="text-[#64748B]">Item Quantity</span>
                <span className="font-semibold capitalize text-[#102A43]">
                  {selectedTask.quantity} {selectedTask.itemType}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Record Version</span>
                <span className="font-mono text-[#475569]">v{selectedTask.version}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-[#102A43]">Notes</div>
              <p className="leading-relaxed text-[#475569]">
                {selectedTask.notes || 'No extra dispatch notes.'}
              </p>
            </div>

            <div className="space-y-2 border-t border-[#EDF2F7] pt-4 text-[#64748B]">
              <div className="flex justify-between">
                <span>Created</span>
                <span>{formatDateTime(selectedTask.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Claimed</span>
                <span>{formatDateTime(selectedTask.claimedAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Collected</span>
                <span>{formatDateTime(selectedTask.collectedAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivered</span>
                <span>{formatDateTime(selectedTask.deliveredAt)}</span>
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
