import React, { useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  ChevronRight,
  GitCompare,
  HeartHandshake,
  HelpCircle,
  Home,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Scale,
  Settings,
  Truck,
  User,
  Users,
  X,
  CheckCheck,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { useRole } from '../../context/RoleContext';
import { useNotifications, useAppState, useInvalidateAppState } from '../../hooks/useAppData';
import { api } from '../../lib/api';
import { cn, formatRelativeTime } from '../../lib/utils';
import { useToast } from '../../context/ToastContext';
import type { UserRole } from '../../types';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  roles: UserRole[];
  end?: boolean;
}

const ROUTE_LABELS: Record<string, string> = {
  '/app': 'Overview',
  '/app/inventory': 'Inventory',
  '/app/shelters': 'Shelter Requests',
  '/app/allocations': 'Allocations',
  '/app/pickups': 'Pickup Tasks',
  '/app/reconciliation': 'Reconciliation',
  '/app/collection-points': 'Collection Points',
  '/app/volunteers': 'Volunteers',
  '/app/activity': 'Activity Log',
  '/app/impact': 'Impact Overview',
  '/app/donor': 'Donor Portal',
  '/app/shelter': 'Shelter Portal',
  '/app/volunteer': 'Volunteer Portal',
  '/app/help': 'Help',
  '/app/settings': 'Settings',
  '/app/profile': 'Profile',
};

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { role, actor, signOut } = useRole();
  const { data } = useAppState();
  const { data: personal } = useNotifications();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const pendingRecCount = data?.overview.kpis.reconciliationAlertsCount || 0;
  const pendingAllocCount = data?.overview.kpis.pendingApprovalsCount || 0;
  const unreadNotifs = (data?.notifications || personal || []).filter((n) => !n.read).length;

  const operationsNav: NavItem[] = useMemo(
    () => [
      { label: 'Overview', to: '/app', icon: LayoutDashboard, roles: ['admin'], end: true },
      { label: 'Donor Dashboard', to: '/app/donor', icon: HeartHandshake, roles: ['donor'] },
      { label: 'Shelter Dashboard', to: '/app/shelter', icon: Home, roles: ['shelter'] },
      { label: 'Volunteer Tasks', to: '/app/volunteer', icon: Truck, roles: ['volunteer'] },
      { label: 'Inventory', to: '/app/inventory', icon: Boxes, roles: ['admin'] },
      { label: 'Shelter Requests', to: '/app/shelters', icon: Home, roles: ['admin'] },
      {
        label: 'Allocations',
        to: '/app/allocations',
        icon: Scale,
        badge: pendingAllocCount,
        roles: ['admin'],
      },
      { label: 'Pickup Tasks', to: '/app/pickups', icon: Truck, roles: ['admin'] },
      {
        label: 'Reconciliation',
        to: '/app/reconciliation',
        icon: GitCompare,
        badge: pendingRecCount,
        roles: ['admin'],
      },
    ],
    [pendingAllocCount, pendingRecCount]
  );

  const managementNav: NavItem[] = [
    { label: 'Collection Points', to: '/app/collection-points', icon: MapPin, roles: ['admin'] },
    { label: 'Volunteers', to: '/app/volunteers', icon: Users, roles: ['admin'] },
    { label: 'Activity Log', to: '/app/activity', icon: Activity, roles: ['admin'] },
  ];

  const reportsNav: NavItem[] = [
    { label: 'Impact Overview', to: '/app/impact', icon: BarChart3, roles: ['admin'] },
  ];

  const bottomNav: NavItem[] = [
    { label: 'Help', to: '/app/help', icon: HelpCircle, roles: ['admin', 'donor', 'shelter', 'volunteer'] },
    { label: 'Settings', to: '/app/settings', icon: Settings, roles: ['admin', 'donor', 'shelter', 'volunteer'] },
    { label: 'Profile', to: '/app/profile', icon: User, roles: ['admin', 'donor', 'shelter', 'volunteer'] },
  ];

  const filterByRole = (items: NavItem[]) => items.filter((item) => item.roles.includes(role));

  const currentLabel = ROUTE_LABELS[location.pathname] || 'Overview';

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
    toast({
      title: 'Signed out',
      description: 'Your session has been ended.',
      variant: 'info',
    });
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      await invalidate();
    } catch {
      toast({ title: 'Could not update notifications', variant: 'error' });
    }
  };

  const renderSection = (title: string, items: NavItem[], onClickItem?: () => void) => {
    const visible = filterByRole(items);
    if (!visible.length) return null;
    return (
      <div className="mb-5">
        <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B]">
          {title}
        </div>
        <nav className="space-y-0.5">
          {visible.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onClickItem}
              className={({ isActive }) =>
                cn(
                  'group flex items-center justify-between rounded-md px-3 py-2 text-[13px] font-medium transition-colors',
                  isActive
                    ? 'bg-[#EFF6FF] text-[#1762B5]'
                    : 'text-[#475569] hover:bg-[#F5F8FC] hover:text-[#102A43]'
                )
              }
            >
              <span className="flex items-center gap-2.5 truncate">
                <item.icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={cn(
                    'ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold',
                    item.to === '/app/reconciliation'
                      ? 'bg-[#FEF2F2] text-[#D64545]'
                      : 'bg-[#FFFBEB] text-[#B45309]'
                  )}
                >
                  {item.badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </div>
    );
  };

  const sidebarContent = (onItemClick?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex h-15 items-center justify-between border-b border-[#DCE5EE] px-4">
        <Link to="/" className="focus:outline-none">
          <BrandMark showSubtitle />
        </Link>
        {onItemClick && (
          <button
            type="button"
            onClick={onItemClick}
            className="rounded-md p-1.5 text-[#64748B] hover:bg-[#F5F8FC] lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        {renderSection('Operations', operationsNav, onItemClick)}
        {renderSection('Management', managementNav, onItemClick)}
        {renderSection('Reports', reportsNav, onItemClick)}
      </div>

      <div className="border-t border-[#DCE5EE] px-3 py-3">
        <nav className="mb-2 space-y-0.5">
          {bottomNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onItemClick}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors',
                  isActive
                    ? 'bg-[#EFF6FF] text-[#1762B5]'
                    : 'text-[#64748B] hover:bg-[#F5F8FC] hover:text-[#102A43]'
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="rounded-md border border-[#DCE5EE] bg-[#F5F8FC] px-3 py-2">
          <div className="text-[11px] font-semibold text-[#102A43] truncate">{actor.name}</div>
          <div className="text-[10px] text-[#64748B] truncate">{actor.title}</div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F5F8FC] text-[#102A43]">
      {/* Desktop Fixed Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[250px] border-r border-[#DCE5EE] bg-white lg:block">
        {sidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#102A43]/35"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-[264px] border-r border-[#DCE5EE] bg-white shadow-popover">
            {sidebarContent(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-[250px]">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-15 items-center justify-between gap-3 border-b border-[#DCE5EE] bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md border border-[#DCE5EE] p-1.5 text-[#102A43] hover:bg-[#F5F8FC] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 items-center gap-1.5 text-xs sm:text-[13px]"
            >
              <Link to="/" className="hidden text-[#64748B] hover:text-[#102A43] sm:inline">
                Blanket Run
              </Link>
              <ChevronRight className="hidden h-3.5 w-3.5 text-[#94A3B8] sm:inline" />
              <span className="truncate font-medium text-[#102A43]">{import.meta.env.MODE === 'rehearsal' ? 'DEMO · ' + actor.name : currentLabel}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Signed-in user identity (derived from verified Cognito session) */}
            <div className="hidden items-center gap-2 rounded-md border border-[#DCE5EE] bg-[#F5F8FC] px-2.5 py-1 md:flex">
              <span className="max-w-[160px] truncate text-xs font-medium text-[#102A43]">
                {actor.name}
              </span>
              <span className="rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#1762B5]">
                {role}
              </span>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              title="Sign out"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#DCE5EE] bg-white px-2.5 text-xs font-medium text-[#64748B] hover:bg-[#F5F8FC] hover:text-[#102A43]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative flex h-8 w-8 items-center justify-center rounded-md border border-[#DCE5EE] bg-white text-[#475569] hover:bg-[#F5F8FC] hover:text-[#102A43]"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D64545] px-1 text-[9px] font-bold text-white">
                    {unreadNotifs}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setNotifOpen(false)}
                  />
                  <div className="absolute right-0 top-10 z-40 w-[320px] max-w-[90vw] rounded-lg border border-[#DCE5EE] bg-white shadow-popover">
                    <div className="flex items-center justify-between border-b border-[#DCE5EE] px-4 py-3">
                      <span className="text-xs font-semibold text-[#102A43]">Notifications</span>
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1762B5] hover:underline"
                      >
                        <CheckCheck className="h-3 w-3" />
                        Mark all read
                      </button>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-[#EDF2F7]">
                      {(data?.notifications || personal || []).length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-[#64748B]">
                          No notifications right now.
                        </div>
                      ) : (
                        (data?.notifications || personal || []).slice(0, 8).map((n) => (
                          <div
                            key={n.id}
                            className={cn(
                              'px-4 py-3',
                              !n.read && 'bg-[#F0F9FF]/60'
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-medium text-[#102A43]">{n.title}</p>
                              <span className="shrink-0 text-[10px] text-[#94A3B8]">
                                {formatRelativeTime(n.timestamp)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748B]">
                              {n.message}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <Link
              to="/app/profile"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#102A43] text-xs font-semibold text-white hover:bg-[#1762B5]"
              title={`${actor.name} (${actor.role})`}
            >
              {actor.name
                .split(' ')
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 pb-20 sm:px-6 lg:pb-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-20 flex h-14 items-center justify-around border-t border-[#DCE5EE] bg-white lg:hidden"
      >
        {(role === 'admin' ? [
          { label: 'Overview', to: '/app', icon: LayoutDashboard, end: true },
          { label: 'Inventory', to: '/app/inventory', icon: Boxes },
          { label: 'Shelters', to: '/app/shelters', icon: Home },
          { label: 'Pickups', to: '/app/pickups', icon: Truck },
        ] : filterByRole([...operationsNav, ...bottomNav])).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium',
                isActive ? 'text-[#1762B5]' : 'text-[#64748B]'
              )
            }
          >
            <item.icon className="h-4 w-4" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
