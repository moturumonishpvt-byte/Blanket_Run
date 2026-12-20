import { useMemo, useState } from 'react';
import { Activity, Search } from 'lucide-react';
import { useAppState } from '../hooks/useAppData';
import { Card, CardContent } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Input, Select } from '../components/ui/FormControls';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui/Feedback';
import { formatDateTime } from '../lib/utils';

const CATEGORY_TONE = {
  donation: 'blue',
  inventory: 'ice',
  request: 'warning',
  allocation: 'blue',
  pickup: 'warning',
  reconciliation: 'danger',
  delivery: 'success',
  system: 'neutral',
} as const;

export function ActivityPage() {
  const { data, isLoading, error, refetch } = useAppState();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');

  const items = useMemo(() => {
    return (data?.activityLog || []).filter((entry) => {
      if (catFilter !== 'all' && entry.category !== catFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          entry.action.toLowerCase().includes(q) ||
          entry.summary.toLowerCase().includes(q) ||
          entry.actor.toLowerCase().includes(q) ||
          entry.entityId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data?.activityLog, catFilter, search]);

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load activity log." onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity & Inventory History"
        subtitle="Immutable chronological audit trail of donations, reservations, claims, changes, and verified deliveries."
      />

      <Card>
        <CardContent className="grid gap-3 py-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, action, record ID, or summary..."
              className="pl-9"
            />
          </div>
          <Select value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="all">All categories</option>
            <option value="donation">Donations</option>
            <option value="inventory">Inventory</option>
            <option value="request">Shelter Requests</option>
            <option value="allocation">Allocations</option>
            <option value="pickup">Pickup Tasks</option>
            <option value="reconciliation">Reconciliations</option>
            <option value="delivery">Deliveries</option>
          </Select>
        </CardContent>
      </Card>

      {items.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No matching activity entries"
          description="Try widening your search or category filter."
        />
      ) : (
        <Card>
          <div className="divide-y divide-[#EDF2F7]">
            {items.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#102A43]">{entry.action}</span>
                    <Badge tone={CATEGORY_TONE[entry.category]}>{entry.category}</Badge>
                    <span className="rounded bg-[#F5F8FC] px-1.5 py-0.5 font-mono text-[10px] text-[#64748B]">
                      {entry.entityId}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#475569]">{entry.summary}</p>
                  <p className="text-[11px] text-[#94A3B8]">
                    Actor: <strong className="text-[#475569]">{entry.actor}</strong> ({entry.actorRole})
                  </p>
                </div>
                <div className="shrink-0 text-[11px] text-[#64748B]">
                  {formatDateTime(entry.timestamp)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
