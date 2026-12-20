import React from 'react';
import { BrowserRouter, useLocation, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { useRole } from './context/RoleContext';
import { ROLE_DEFAULT_ROUTE } from './lib/auth';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { InventoryPage } from './pages/InventoryPage';
import { SheltersPage } from './pages/SheltersPage';
import { AllocationsPage } from './pages/AllocationsPage';
import { PickupsPage } from './pages/PickupsPage';
import { ReconciliationPage } from './pages/ReconciliationPage';
import { ActivityPage } from './pages/ActivityPage';
import { DonorDashboardPage } from './pages/DonorDashboardPage';
import { ShelterDashboardPage } from './pages/ShelterDashboardPage';
import { VolunteerDashboardPage } from './pages/VolunteerDashboardPage';
import {
  CollectionPointsPage,
  HelpPage,
  ImpactPage,
  ProfilePage,
  SettingsPage,
  VolunteersPage,
} from './pages/ManagementPages';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const path = useLocation().pathname.toLowerCase().replace(/\/+$/, '');
  const { isAuthenticated, isLoading, role } = useRole();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F8FC] text-sm text-[#64748B]">
        Verifying your session…
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const portals = Object.values(ROLE_DEFAULT_ROUTE).filter(route => route !== '/app');
  const shared = ['/app/help', '/app/settings', '/app/profile'];
  if (role === 'admin' ? portals.includes(path) : !shared.includes(path) && path !== ROLE_DEFAULT_ROUTE[role]) {
    return <Navigate to={ROLE_DEFAULT_ROUTE[role]} replace />;
  }
  return <>{children}</>;
}

function RoleIndexRedirect() {
  const { role } = useRole();
  if (role === 'admin') {
    return <OverviewPage />;
  }
  return <Navigate to={ROLE_DEFAULT_ROUTE[role]} replace />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/app"
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route index element={<RoleIndexRedirect />} />
          <Route path="inventory" element={<InventoryPage />} />
          <Route path="shelters" element={<SheltersPage />} />
          <Route path="allocations" element={<AllocationsPage />} />
          <Route path="pickups" element={<PickupsPage />} />
          <Route path="reconciliation" element={<ReconciliationPage />} />
          <Route path="collection-points" element={<CollectionPointsPage />} />
          <Route path="volunteers" element={<VolunteersPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="impact" element={<ImpactPage />} />
          <Route path="donor" element={<DonorDashboardPage />} />
          <Route path="shelter" element={<ShelterDashboardPage />} />
          <Route path="volunteer" element={<VolunteerDashboardPage />} />
          <Route path="help" element={<HelpPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="profile" element={<ProfilePage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
