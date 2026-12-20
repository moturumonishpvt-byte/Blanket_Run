import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useRole } from '../context/RoleContext';

export const APP_STATE_KEY = ['blanket-run-state'] as const;

function useScopedData<T>(name: string, load: () => Promise<T>, enabled = true) {
  const { actor, isAuthenticated } = useRole();
  return useQuery({
    queryKey: [...APP_STATE_KEY, actor.sub, actor.role, name],
    queryFn: load,
    enabled: enabled && isAuthenticated,
    refetchInterval: query => query.state.error ? false : 15000,
    staleTime: 3000,
  });
}

export function useAppState(enabled = true) {
  const { role } = useRole();
  return useScopedData('admin', api.getState, enabled && role === 'admin');
}

export function useNotifications() {
  const { role } = useRole();
  return useScopedData('notifications', api.getNotifications, role !== 'admin');
}

export function useDonorData() {
  return useScopedData('donor', async () => {
    const [donations, collectionPoints] = await Promise.all([api.getDonations(), api.getCollectionPoints()]);
    return { donations, collectionPoints: collectionPoints.filter(cp => cp.status === 'active') };
  });
}

export function useShelterData() {
  return useScopedData('shelter', async () => ({ shelterRequests: await api.getShelters() }));
}

export function useVolunteerData() {
  return useScopedData('volunteer', async () => ({ pickupTasks: await api.getPickups() }));
}

export function useInvalidateAppState() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: APP_STATE_KEY });
}
