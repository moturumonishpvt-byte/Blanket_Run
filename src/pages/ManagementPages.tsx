import { ShelterProfileForm, coordinates } from './ShelterProfile';
import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  HelpCircle,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  ShieldCheck,
  Truck,
  User,
  Users,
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
import { useAppState, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/Badge';
import { Input, Label, Select } from '../components/ui/FormControls';
import { Modal } from '../components/ui/Overlay';
import { DemoNotice, ErrorState, PageHeader, Skeleton, StatCard } from '../components/ui/Feedback';

export function CollectionPointsPage() {
  const { data, isLoading, error, refetch } = useAppState();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [form, setForm] = useState({
    name: '',
    address: '',
    district: 'Central',
    contactName: '',
    contactPhone: '',
    openHours: '09:00 – 19:00',
    capacity: '200',
  });

  if (isLoading) return <Skeleton className="h-80 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load collection points." onRetry={() => refetch()} />;
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createCollectionPoint({
        ...form, ...coordinates(lat, lng),
        capacity: Number(form.capacity),
        actorName: actor.name,
      });
      await invalidate();
      setOpen(false);
      setLat(''); setLng('');
      setForm({
        name: '',
        address: '',
        district: 'Central',
        contactName: '',
        contactPhone: '',
        openHours: '09:00 – 19:00',
        capacity: '200',
      });
      toast({ title: 'Collection point added', variant: 'success' });
    } catch (err) {
      toast({
        title: 'Failed to add depot',
        description: err instanceof Error ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Collection Points"
        subtitle="Active community drop-off depots holding blankets and winter jackets."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Collection Point
          </Button>
        }
      />

      <div className="grid gap-4 md:grid-cols-2">
        {data.collectionPoints.map((cp) => {
          const items = data.inventory.filter((i) => i.collectionPointId === cp.id);
          const avail = items.reduce((s, i) => s + i.availableQuantity, 0);
          const resv = items.reduce((s, i) => s + i.reservedQuantity, 0);
          const deliv = items.reduce((s, i) => s + i.deliveredQuantity, 0);
          return (
            <Card key={cp.id}>
              <CardHeader>
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-md bg-[#EFF6FF] text-[#1762B5]">
                    <MapPin className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle>{cp.name}</CardTitle>
                    <CardDescription>{cp.address}</CardDescription>
                  </div>
                </div>
                <StatusBadge status={cp.status} />
              </CardHeader>
              <CardContent className="space-y-4 text-xs">
                <div className="grid grid-cols-3 gap-2 rounded-md border border-[#DCE5EE] bg-[#F5F8FC] p-3 text-center">
                  <div>
                    <div className="text-[10px] uppercase text-[#64748B]">Available</div>
                    <div className="mt-0.5 text-lg font-semibold tabular-nums text-[#16845C]">
                      {avail}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-[#64748B]">Reserved</div>
                    <div className="mt-0.5 text-lg font-semibold tabular-nums text-[#1762B5]">
                      {resv}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-[#64748B]">Delivered</div>
                    <div className="mt-0.5 text-lg font-semibold tabular-nums text-[#102A43]">
                      {deliv}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 text-[#64748B]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> {cp.openHours}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <User className="h-3.5 w-3.5" /> {cp.contactName}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5" /> {cp.contactPhone}
                  </span>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add Collection Point"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={handleAdd} loading={busy}>Create Depot</Button>
          </>
        }
      >
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <Label>Depot Name *</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Address *</Label>
              <Input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Contact Name</Label>
              <Input
                value={form.contactName}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
              />
            </div>
            <div>
              <Label>Open Hours</Label>
              <Input
                value={form.openHours}
                onChange={(e) => setForm({ ...form, openHours: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <label>Latitude (optional)<Input value={lat} onChange={e => setLat(e.target.value)} /></label>
            <label>Longitude (optional)<Input value={lng} onChange={e => setLng(e.target.value)} /></label>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function VolunteersPage() {
  const { data, isLoading, error, refetch } = useAppState();
  if (isLoading) return <Skeleton className="h-80 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load volunteers." onRetry={() => refetch()} />;
  }

  const roster = new Map(data.volunteers.map(v => [v.id, v]));
  for (const task of data.pickupTasks) {
    if (!task.claimedById || task.claimedByRole === 'admin') continue;
    const id = task.claimedById;
    const profile = roster.get(id);
    roster.set(id, profile ?? {
      id, name: task.claimedByName || id, phone: '—', district: '—', vehicleType: '—',
      status: 'available', completedDeliveries: 0, isDemo: task.isDemo,
    });
  }
  const volunteers = Array.from(roster.values()).map(profile => {
    const tasks = data.pickupTasks.filter(t => t.claimedById === profile.id);
    const active = tasks.some(t => t.status === 'claimed' || t.status === 'collected');
    return { ...profile, status: active ? 'on_task' : profile.status,
      completedDeliveries: tasks.filter(t => t.status === 'delivered').length };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Volunteers"
        subtitle="Dispatch availability, vehicle capacity, and verified completion counts."
      />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#DCE5EE] bg-[#F5F8FC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              <tr>
                <th className="px-5 py-3">Volunteer</th>
                <th className="px-3 py-3">District</th>
                <th className="px-3 py-3">Vehicle</th>
                <th className="px-3 py-3">Phone</th>
                <th className="px-3 py-3 text-right">Completed</th>
                <th className="px-5 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {!volunteers.length && <tr><td colSpan={6} className="p-4">No volunteer profiles or claims yet.</td></tr>}
              {volunteers.map((v) => (
                <tr key={v.id} className="hover:bg-[#F5F8FC]/60">
                  <td className="px-5 py-3.5 font-semibold text-[#102A43]">{v.name}</td>
                  <td className="px-3 py-3.5 text-[#475569]">{v.district}</td>
                  <td className="px-3 py-3.5 text-[#475569]">{v.vehicleType}</td>
                  <td className="px-3 py-3.5 text-[#64748B]">{v.phone}</td>
                  <td className="px-3 py-3.5 text-right font-semibold tabular-nums text-[#16845C]">
                    {v.completedDeliveries}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <StatusBadge status={v.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export function ImpactPage() {
  const { data, isLoading, error, refetch } = useAppState();
  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load impact overview." onRetry={() => refetch()} />;
  }

  const { kpis } = data.overview;
  const runs = kpis.completedDeliveriesCount + kpis.activePickupTasks;
  const districts = new Map<string, number>();
  for (const row of data.shelterRequests) {
    if (row.district?.trim()) districts.set(row.district, (districts.get(row.district) ?? 0) + row.blanketsDelivered + row.jacketsDelivered);
  }
  const chartData = data.shelterRequests.map((s) => ({
    name: s.shelterName,
    Needed: s.blanketsNeeded + s.jacketsNeeded,
    Allocated: s.blanketsAllocated + s.jacketsAllocated,
    Delivered: s.blanketsDelivered + s.jacketsDelivered,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Impact Overview"
        subtitle="Verified delivery metrics across winter relief operations. Only backend-verified deliveries are counted."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Verified Delivered Units"
          value={kpis.totalDeliveredUnits}
          icon={CheckCircle2}
          accent="success"
        />
        <StatCard
          label="Completed Pickup Runs"
          value={kpis.completedDeliveriesCount}
          icon={Truck}
          accent="blue"
        />
        <StatCard
          label="Assigned Couriers"
          value={new Set(data.pickupTasks.filter(t => t.status === 'claimed' || t.status === 'collected').map(t => t.claimedById).filter(Boolean)).size}
          icon={Users}
          accent="navy"
        />
        <StatCard
          label="Active Depots"
          value={data.collectionPoints.filter(cp => cp.status === 'active').length}
          icon={MapPin}
          accent="blue"
        />
        <StatCard label="Donation Receipts" value={data.donations.length} icon={CheckCircle2} accent="blue" />
        <StatCard label="Units Donated" value={data.donations.reduce((n, d) => n + d.quantity, 0)} icon={Truck} accent="navy" />
        <StatCard label="Fulfilled Requests" value={data.shelterRequests.filter(s =>
          s.status === 'fulfilled' && s.blanketsNeeded + s.jacketsNeeded > 0
        ).length} icon={CheckCircle2} accent="success" />
        <StatCard label="Pending Requests" value={kpis.activeShelterRequests} icon={Clock} accent="navy" />
        <StatCard label="Delivery Completion" value={runs ? Math.round(100 * kpis.completedDeliveriesCount / runs) + '%' : '—'}
          sublabel="Completed runs divided by completed and active runs" icon={CheckCircle2} accent="success" />
        <StatCard label="Pending Deliveries" value={kpis.activePickupTasks} icon={Truck} accent="blue" />
      </div>

      <Card><CardContent className="space-y-3 text-sm">
        <h2 className="font-semibold">Delivered units by shelter district</h2>
        {!districts.size && <p>No shelter locations recorded.</p>}
        {Array.from(districts).sort((a,b) => b[1]-a[1]).map(([district, count]) =>
          <div key={district} className="grid grid-cols-3 items-center gap-3">
            <span>{district}</span><progress className="w-full accent-emerald-600" aria-label={district} value={count} max={Math.max(1,kpis.totalDeliveredUnits)} />
            <span>{count} delivered</span>
          </div>)}
      </CardContent></Card>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Shelter fulfillment progress</CardTitle>
            <CardDescription>
              Needed vs. allocated vs. backend-verified delivered units
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#64748B', fontSize: 12 }} axisLine={{ stroke: '#DCE5EE' }} tickLine={false} />
                <YAxis tick={{ fill: '#64748B', fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #DCE5EE', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar isAnimationActive={false} dataKey="Needed" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="Allocated" fill="#70B7E8" radius={[4, 4, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="Delivered" fill="#16845C" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>


    </div>
  );
}

export function HelpPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Help & Operational Guide" subtitle="Quick reference for Blanket Run workflows and role responsibilities." />
      <div className="grid gap-4 md:grid-cols-2">
        {[
          {
            title: 'Inventory Integrity',
            body: 'Available, reserved, and delivered quantities are strictly separated. Donations increment available stock; admin-approved allocations move stock to reserved; verified volunteer deliveries move reserved to delivered.',
          },
          {
            title: 'Smart Allocation Approval',
            body: 'Recommendations rank nearby collection points using distance, district match, and stock coverage. No stock is ever reserved automatically without explicit admin approval.',
          },
          {
            title: 'Volunteer Claim Conflict Locking',
            body: 'Every pickup task carries a version counter. If two volunteers attempt to claim the same task, the backend rejects the second claim with HTTP 409 Conflict.',
          },
          {
            title: 'Requirement Change Reconciliation',
            body: 'When a shelter lowers a request below already-allocated quantities (e.g., 15 → 8), a reconciliation alert flags the 7 excess units. Completed deliveries are never cancelled.',
          },
        ].map((item) => (
          <Card key={item.title}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <HelpCircle className="h-4 w-4 text-[#1762B5]" />
                {item.title}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs leading-relaxed text-[#475569]">{item.body}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function SettingsPage() {
  if (import.meta.env.MODE === 'rehearsal') return <p>Local rehearsal · Fictional identities · Lambda handler with temporary Moto storage</p>;
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Environment configuration and authentication details." />
      <Card>
        <CardHeader>
          <CardTitle>Backend & Authentication</CardTitle>
          <CardDescription>API Gateway endpoint protected by AWS Cognito JWT authorizer</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC] p-3 font-mono text-[#102A43]">
            VITE_API_BASE_URL = {import.meta.env.VITE_API_BASE_URL || '/api'}
          </div>
          <div className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC] p-3 font-mono text-[#102A43]">
            VITE_AWS_REGION = {import.meta.env.VITE_AWS_REGION || 'ap-southeast-2'}
          </div>
          <div className="flex items-center gap-2 text-[#16845C]">
            <ShieldCheck className="h-4 w-4" />
            Demo reset is disabled in production. Roles are enforced server-side from verified Cognito group claims.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function ProfilePage() {
  const { actor, role, signOut } = useRole();
  return (
    <div className="space-y-6">
      <PageHeader title="Profile & Access" subtitle={import.meta.env.MODE === 'rehearsal' ? 'Fictional local account' : 'Account and Cognito group membership'} />
      {role === 'shelter' && <ShelterProfileForm />}
      <Card className="max-w-xl">
        <CardContent className="space-y-5">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#102A43] text-sm font-semibold text-white">
              {actor.name
                .split(' ')
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </div>
            <div>
              <div className="text-base font-semibold text-[#102A43]">{actor.name}</div>
              <div className="text-xs text-[#64748B]">{actor.title}{actor.email ? ` · ${actor.email}` : ''}</div>
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-[#DCE5EE] bg-[#F5F8FC] p-3 text-xs">
            <div><span className="text-[#64748B]">Resolved role:</span> <strong className="uppercase text-[#102A43]">{role}</strong></div>
            <div><span className="text-[#64748B]">Cognito groups:</span> <span className="font-mono text-[#102A43]">{actor.groups.join(', ') || 'None'}</span></div>
            <div><span className="text-[#64748B]">User ID (sub):</span> <span className="font-mono text-[#102A43]">{actor.sub || '—'}</span></div>
          </div>

          <Button variant="outline" onClick={() => void signOut()}>
            Sign Out
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
