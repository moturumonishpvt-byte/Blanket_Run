import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  GitCompare,
  HeartHandshake,
  Home,
  MapPin,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { BrandMark } from '../components/layout/BrandMark';
import { Button } from '../components/ui/Button';
import { Badge, UrgencyBadge } from '../components/ui/Badge';
import { useAppState } from '../hooks/useAppData';
import { useRole } from '../context/RoleContext';

export function LandingPage() {
  const navigate = useNavigate();
  const { isAuthenticated, role } = useRole();
  // Never call admin-only /api/state for unauthenticated or non-admin visitors.
  const canReadAdminOverview = isAuthenticated && role === 'admin';
  const { data } = useAppState(canReadAdminOverview);

  const kpis = canReadAdminOverview ? data?.overview.kpis : undefined;
  const openShelters = canReadAdminOverview
    ? (data?.shelterRequests || []).filter((s) => s.status !== 'fulfilled').slice(0, 3)
    : [];
  const points = canReadAdminOverview ? (data?.collectionPoints || []).slice(0, 4) : [];

  const goAsRole = (_role: 'admin' | 'donor' | 'shelter' | 'volunteer', path: string) => {
    navigate(isAuthenticated && role ? path : '/login');
  };

  return (
    <div className="min-h-screen bg-[#F5F8FC] text-[#102A43]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[#DCE5EE] bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="focus:outline-none">
            <BrandMark showSubtitle />
          </Link>
          <nav className="hidden items-center gap-6 text-sm font-medium text-[#475569] md:flex">
            <a href="#how-it-works" className="hover:text-[#102A43]">How it works</a>
            <a href="#collection-points" className="hover:text-[#102A43]">Collection points</a>
            <a href="#shelter-needs" className="hover:text-[#102A43]">Shelter needs</a>
            <a href="#tracking" className="hover:text-[#102A43]">Tracking</a>
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => goAsRole('volunteer', '/app/volunteer')}>
              Volunteer
            </Button>
            <Button size="sm" onClick={() => goAsRole('admin', '/app')}>
              Open Ops Console
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="border-b border-[#DCE5EE] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-22">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#DCE5EE] bg-[#F5F8FC] px-3 py-1 text-xs font-medium text-[#1762B5]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#16845C]" />
                Every Blanket. Tracked. Delivered.
              </div>
              <h1 className="text-4xl font-semibold tracking-tight text-[#102A43] sm:text-5xl lg:leading-[1.1]">
                Warmth Should Reach Those Who Need It.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#64748B] sm:text-lg">
                Connect winter donations, shelter needs and volunteers through one transparent
                relief coordination platform.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button size="lg" onClick={() => goAsRole('donor', '/app/donor')}>
                  <HeartHandshake className="h-4 w-4" />
                  Donate Supplies
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => goAsRole('shelter', '/app/shelter')}
                >
                  <Home className="h-4 w-4" />
                  Request Relief
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => goAsRole('volunteer', '/app/volunteer')}
                >
                  <Truck className="h-4 w-4" />
                  Volunteer
                </Button>
              </div>
              <p className="mt-4 text-xs text-[#64748B]">
                Sign in with your assigned account to see operational records.
              </p>
            </div>

            {/* Crisp Live Operational Snapshot Card */}
            <div className="lg:col-span-5">
              <div className="rounded-xl border border-[#DCE5EE] bg-[#F5F8FC] p-4 shadow-card">
                <div className="rounded-lg border border-[#DCE5EE] bg-white p-5">
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] pb-3.5">
                    <div>
                      <div className="text-xs font-semibold text-[#102A43]">
                        {canReadAdminOverview ? 'Live Relief Snapshot' : 'Protected Operations Console'}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {canReadAdminOverview
                          ? 'Synced with backend API'
                          : 'Sign in required to view operational data'}
                      </div>
                    </div>
                    <Badge tone={canReadAdminOverview ? 'success' : 'ice'} dot>
                      {canReadAdminOverview ? 'Authenticated' : 'Private'}
                    </Badge>
                  </div>

                  {canReadAdminOverview ? (
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <div className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC]/60 p-3">
                        <div className="text-[11px] text-[#64748B]">Available Blankets</div>
                        <div className="mt-1 text-2xl font-semibold tabular-nums text-[#102A43]">
                          {kpis?.availableBlankets ?? '—'}
                        </div>
                        <div className="text-[10px] text-[#64748B]">
                          {kpis?.reservedBlankets ?? '—'} reserved
                        </div>
                      </div>
                      <div className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC]/60 p-3">
                        <div className="text-[11px] text-[#64748B]">Available Jackets</div>
                        <div className="mt-1 text-2xl font-semibold tabular-nums text-[#102A43]">
                          {kpis?.availableJackets ?? '—'}
                        </div>
                        <div className="text-[10px] text-[#64748B]">
                          {kpis?.reservedJackets ?? '—'} reserved
                        </div>
                      </div>
                      <div className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC]/60 p-3">
                        <div className="text-[11px] text-[#64748B]">Active Requests</div>
                        <div className="mt-1 text-2xl font-semibold tabular-nums text-[#102A43]">
                          {kpis?.activeShelterRequests ?? '—'}
                        </div>
                        <div className="text-[10px] text-[#D64545]">
                          {kpis?.reconciliationAlertsCount ?? '—'} needs review
                        </div>
                      </div>
                      <div className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC]/60 p-3">
                        <div className="text-[11px] text-[#64748B]">Active Pickups</div>
                        <div className="mt-1 text-2xl font-semibold tabular-nums text-[#102A43]">
                          {kpis?.activePickupTasks ?? '—'}
                        </div>
                        <div className="text-[10px] text-[#16845C]">
                          {kpis?.totalDeliveredUnits ?? '—'} units verified
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3 rounded-md border border-[#DCE5EE] bg-[#F5F8FC]/60 p-4 text-xs text-[#475569]">
                      <p className="font-medium text-[#102A43]">
                        Operational counts, shelter locations, and volunteer tasks are protected by
                        AWS Cognito role-based access control.
                      </p>
                      <Button size="sm" onClick={() => navigate('/login')}>
                        Sign In to Access Console
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}

                  <div className="mt-4 rounded-md border border-[#DCE5EE] bg-[#EFF6FF]/60 px-3 py-2.5 text-[11px] text-[#102A43]">
                    <div className="flex items-center gap-1.5 font-medium text-[#1762B5]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Conflict-safe volunteer claims
                    </div>
                    <p className="mt-0.5 text-[#475569]">
                      Backend version checks prevent double-claiming pickups and protect completed
                      deliveries when shelter counts change.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="max-w-2xl">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#1762B5]">
            Operational Workflow
          </div>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-[#102A43] sm:text-[28px]">
            How Blanket Run coordinates winter relief
          </h2>
          <p className="mt-2 text-sm text-[#64748B]">
            Every step writes to a single auditable source of truth separating available, reserved,
            and verified delivered inventory.
          </p>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-4">
          {[
            {
              step: '01',
              title: 'Log supply stock',
              desc: 'Donors register blankets and jackets directly to verified neighborhood collection points.',
              icon: Boxes,
            },
            {
              step: '02',
              title: 'Capture shelter needs',
              desc: 'Shelters publish itemized demand with urgency levels and update quantities when conditions shift.',
              icon: Home,
            },
            {
              step: '03',
              title: 'Review smart match',
              desc: 'Admins review proximity-ranked allocation recommendations before reserving any stock.',
              icon: GitCompare,
            },
            {
              step: '04',
              title: 'Claim & verify delivery',
              desc: 'Volunteers claim single pickup tasks with conflict locking, confirm pickup, and verify drop-off.',
              icon: ClipboardCheck,
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-lg border border-[#DCE5EE] bg-white p-5 shadow-card"
            >
              <div className="flex items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#EFF6FF] text-[#1762B5]">
                  <item.icon className="h-4 w-4" />
                </div>
                <span className="text-xs font-semibold tabular-nums text-[#94A3B8]">
                  {item.step}
                </span>
              </div>
              <h3 className="mt-4 text-sm font-semibold text-[#102A43]">{item.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748B]">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Collection Points & Shelter Needs */}
      <section id="collection-points" className="border-y border-[#DCE5EE] bg-white py-16">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-2">
          <div>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold tracking-tight text-[#102A43]">
                  Collection points
                </h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  Active drop-off hubs
                </p>
              </div>
              <Link
                to="/app/collection-points"
                className="text-xs font-medium text-[#1762B5] hover:underline"
              >
                View all depots
              </Link>
            </div>
            <div className="mt-5 space-y-3">
              {points.map((cp) => (
                <div
                  key={cp.id}
                  className="flex items-start justify-between gap-4 rounded-lg border border-[#DCE5EE] bg-[#F5F8FC]/40 p-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#DCE5EE] bg-white text-[#1762B5]">
                      <MapPin className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-[#102A43]">{cp.name}</div>
                      <div className="mt-0.5 text-xs text-[#64748B]">{cp.address}</div>
                      <div className="mt-1 text-[11px] text-[#64748B]">
                        {cp.district} District · Open {cp.openHours}
                      </div>
                    </div>
                  </div>
                  <Badge tone="success" dot>Active</Badge>
                </div>
              ))}
            </div>
          </div>

          <div id="shelter-needs">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold tracking-tight text-[#102A43]">
                  Active shelter requests
                </h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  Requests awaiting fulfillment
                </p>
              </div>
              <Link
                to="/app/shelters"
                className="text-xs font-medium text-[#1762B5] hover:underline"
              >
                Open board
              </Link>
            </div>
            <div className="mt-5 space-y-3">
              {openShelters.map((s) => {
                const bRem = Math.max(0, s.blanketsNeeded - s.blanketsAllocated);
                const jRem = Math.max(0, s.jacketsNeeded - s.jacketsAllocated);
                return (
                  <div
                    key={s.id}
                    className="rounded-lg border border-[#DCE5EE] bg-white p-4 shadow-card"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-[#102A43]">{s.shelterName}</div>
                        <div className="mt-0.5 text-xs text-[#64748B]">{s.location}</div>
                      </div>
                      <UrgencyBadge urgency={s.urgency} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-[#EDF2F7] pt-3 text-xs text-[#475569]">
                      <span>
                        Blankets needed: <strong className="text-[#102A43]">{s.blanketsNeeded}</strong>{' '}
                        <span className="text-[#64748B]">({bRem} unallocated)</span>
                      </span>
                      <span>
                        Jackets needed: <strong className="text-[#102A43]">{s.jacketsNeeded}</strong>{' '}
                        <span className="text-[#64748B]">({jRem} unallocated)</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Transparent Tracking & Impact */}
      <section id="tracking" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="rounded-xl border border-[#DCE5EE] bg-[#102A43] p-8 text-white sm:p-10">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#70B7E8]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Auditable Winter Relief Logistics
              </div>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                Built for operational clarity when requirements change.
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#CBD5E1]">
                When a shelter reduces a request from 15 blankets to 8, Blanket Run automatically
                identifies the 7 uncommitted excess units, preserves already-completed deliveries,
                and lets admins release or reallocate stock with a full activity trail.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 lg:col-span-5 lg:justify-end">
              <Button
                variant="outline"
                className="border-white/25 bg-white/10 text-white hover:bg-white/20"
                onClick={() => goAsRole('admin', '/app/reconciliation')}
              >
                Inspect Reconciliation Flow
              </Button>
              <Button
                className="bg-[#70B7E8] text-[#102A43] hover:bg-[#8CC6ED]"
                onClick={() => goAsRole('admin', '/app')}
              >
                Enter Operations Console
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#DCE5EE] bg-white py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 text-xs text-[#64748B] sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="border-l border-[#DCE5EE] pl-3">
              Winter Relief Intelligence Platform
            </span>
          </div>
          <div>
            Operational data is restricted to authorized accounts.
          </div>
        </div>
      </footer>
    </div>
  );
}
