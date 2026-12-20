import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type ShelterProfile } from '../lib/api';
import { useRole } from '../context/RoleContext';
import { useToast } from '../context/ToastContext';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/FormControls';

export function useProfile() {
  const { actor } = useRole();
  return useQuery({queryKey: ['shelter-profile', actor.sub], queryFn: api.getProfile, enabled: actor.role === 'shelter'});
}

export function coordinates(lat: string, lng: string) {
  if (!lat.trim() && !lng.trim()) return {};
  if (!lat.trim() || !lng.trim() || !(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180))
    throw new Error('Enter latitude between −90 and 90 and longitude between −180 and 180.');
  return {lat: Number(lat), lng: Number(lng)};
}

export function ShelterProfileForm() {
  const profile = useProfile();
  if (profile.error) return <button onClick={() => profile.refetch()}>Profile unavailable. Retry</button>;
  if (!profile.data) return <p>Loading profile…</p>;
  return <Editor key={profile.data.version} profile={profile.data} />;
}

function Editor({ profile }: { profile: Partial<ShelterProfile> }) {
  const {actor} = useRole();
  const client = useQueryClient();
  const {toast} = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form className="max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm" onSubmit={async e => {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const get = (name: string) => String(values.get(name) ?? '').trim();
    setBusy(true);
    try {
      const saved = await api.saveProfile({
        shelterName:get('shelterName'), district:get('district'), location:get('location'),
        contactName:get('contactName'), contactPhone:get('contactPhone'),
        expectedVersion:profile.version ?? 0, ...coordinates(get('lat'),get('lng')),
      });
      client.setQueryData(['shelter-profile',actor.sub], saved);
      toast({title:'Profile saved for future requests', variant:'success'});
    } catch (err) { setError(err instanceof Error ? err.message : 'Save failed'); }
    finally { setBusy(false); }
  }}>
    <h2 className="font-semibold">Shelter profile</h2>
    <p>New requests use these details. Existing deliveries keep their original destination.</p>
    {([['shelterName','Organization'],['location','Delivery address'],['district','District'],['contactName','Contact name'],
       ['contactPhone','Phone (optional)'],['lat','Latitude (optional)'],['lng','Longitude (optional)']] as const).map(([key,label]) =>
      <label key={key} className="block">{label}<Input name={key} maxLength={200} defaultValue={profile[key] ?? ''}
        required={!['contactPhone','lat','lng'].includes(key)} /></label>)}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <Button type="submit" loading={busy}>Save profile</Button>
  </form>;
}
