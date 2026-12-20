import { useProfile } from './ShelterProfile';
import React, { useState } from 'react';

import { AlertTriangle, CheckCircle2, Edit3, Home, Plus } from 'lucide-react';
import { useShelterData, useInvalidateAppState } from '../hooks/useAppData';
import { api, ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useRole } from '../context/RoleContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge, UrgencyBadge } from '../components/ui/Badge';
import { Input, Label, Select, Textarea } from '../components/ui/FormControls';
import { Modal } from '../components/ui/Overlay';
import { ErrorState, PageHeader, Skeleton } from '../components/ui/Feedback';
import type { ShelterRequest, UrgencyLevel } from '../types';

export function ShelterDashboardPage() {
  const { data, isLoading, error, refetch } = useShelterData();
  const invalidate = useInvalidateAppState();
  const { toast } = useToast();
  const { actor } = useRole();

  const [editTarget, setEditTarget] = useState<ShelterRequest | null>(null);
  const [editBlankets, setEditBlankets] = useState('0');
  const [editJackets, setEditJackets] = useState('0');
  const [createOpen, setCreateOpen] = useState(false);
  const [newForm, setNewForm] = useState({
    shelterName: '',
    location: '',
    district: 'North',
    blanketsNeeded: '15',
    jacketsNeeded: '8',
    urgency: 'high' as UrgencyLevel,
    notes: '',
  });
  const {data: profile, isLoading: loadingProfile, error: profileError} = useProfile();
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) {
    return <ErrorState message="Could not load shelter portal." onRetry={() => refetch()} />;
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true);
    try {
      const res = await api.updateShelterRequest(editTarget.id, {
        expectedVersion: editTarget.version,
        blanketsNeeded: Number(editBlankets),
        jacketsNeeded: Number(editJackets),
        actorName: actor.name,
        actorRole: 'shelter',
      });
      await invalidate();
      setEditTarget(null);
      toast({
        title: res.reconciliations.length > 0 ? 'Change flagged for admin review' : 'Requirements updated',
        description:
          res.reconciliations.length > 0
            ? 'Excess allocation detected and sent to Reconciliation.'
            : 'Shelter request counts saved.',
        variant: res.reconciliations.length > 0 ? 'warning' : 'success',
      });
    } catch (err) {
      toast({
        title: 'Update failed',
        description: err instanceof ApiError ? err.message : 'Server error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createShelterRequest({
        ...newForm,
        contactName: profile?.contactName || actor.name,
        ...(newForm.location === profile?.location && newForm.district === profile?.district && profile.lat != null && profile.lng != null
          ? {lat: profile.lat, lng: profile.lng} : {}),
        blanketsNeeded: Number(newForm.blanketsNeeded),
        jacketsNeeded: Number(newForm.jacketsNeeded),
      });
      await invalidate();
      setCreateOpen(false);
      toast({ title: 'Requirement submitted', variant: 'success' });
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
        title="Shelter Dashboard"
        subtitle="Submit winter supply requirements, adjust counts when occupancy shifts, and track incoming deliveries."
        actions={
          <Button disabled={loadingProfile} onClick={() => {
            setNewForm({shelterName:profile?.shelterName ?? '', location:profile?.location ?? '',
              district:profile?.district ?? 'North', blanketsNeeded:'15', jacketsNeeded:'8', urgency:'high', notes:''});
            setDraft(''); setHint(''); setCreateOpen(true);
          }}>
            <Plus className="h-4 w-4" />
            Submit Requirement
          </Button>
        }
      />

      {profileError && <p role="alert">Profile unavailable. Enter details manually or reload.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {!data.shelterRequests.length && <p>No requests yet. Submit a requirement to begin.</p>}
        {data.shelterRequests.map((s) => {
          const bPct = s.blanketsNeeded
            ? Math.min(100, Math.round((s.blanketsDelivered / s.blanketsNeeded) * 100))
            : 100;
          const jPct = s.jacketsNeeded
            ? Math.min(100, Math.round((s.jacketsDelivered / s.jacketsNeeded) * 100))
            : 100;
          return (
            <Card key={s.id}>
              <CardHeader>
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#EFF6FF] text-[#1762B5]">
                    <Home className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle>{s.shelterName}</CardTitle>
                    <CardDescription>{s.location}</CardDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <UrgencyBadge urgency={s.urgency} />
                  <StatusBadge status={s.status} />
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3 text-xs">
                  <div>
                    <div className="mb-1 flex justify-between">
                      <span className="font-medium text-[#102A43]">Blankets</span>
                      <span className="tabular-nums text-[#64748B]">
                        {s.blanketsDelivered} delivered · {s.blanketsAllocated} allocated · {s.blanketsNeeded} needed
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-[#E2E8F0]">
                      <div className="h-full rounded-full bg-[#16845C]" style={{ width: `${bPct}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between">
                      <span className="font-medium text-[#102A43]">Jackets</span>
                      <span className="tabular-nums text-[#64748B]">
                        {s.jacketsDelivered} delivered · {s.jacketsAllocated} allocated · {s.jacketsNeeded} needed
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-[#E2E8F0]">
                      <div className="h-full rounded-full bg-[#1762B5]" style={{ width: `${jPct}%` }} />
                    </div>
                  </div>
                </div>

                {s.status === 'reconciliation_needed' && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Requirement change pending admin review
                    </span>

                  </div>
                )}

                <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-3">
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#16845C]" />
                    Contact: {s.contactName}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditTarget(s);
                      setEditBlankets(String(s.blanketsNeeded));
                      setEditJackets(String(s.jacketsNeeded));
                    }}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit Requirements
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Update Shelter Requirements"
        description={editTarget?.shelterName}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button onClick={handleSaveEdit} loading={busy}>Save Changes</Button>
          </>
        }
      >
        <form onSubmit={handleSaveEdit} className="grid grid-cols-2 gap-4">
          <div>
            <Label>Blankets Needed</Label>
            <Input
              type="number"
              min={0}
              value={editBlankets}
              onChange={(e) => setEditBlankets(e.target.value)}
            />
          </div>
          <div>
            <Label>Jackets Needed</Label>
            <Input
              type="number"
              min={0}
              value={editJackets}
              onChange={(e) => setEditJackets(e.target.value)}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Submit New Requirement"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" form="new-requirement" loading={busy}>Submit</Button>
          </>
        }
      >
        <form id="new-requirement" onSubmit={handleCreate} className="space-y-4">
          <div className="space-y-2 rounded-lg bg-sky-50 p-3 text-xs">
            <label>Request assistant · English
              <Textarea maxLength={1000} placeholder="Urgently need 10 blankets and 4 jackets tonight"
                value={draft} onChange={e => setDraft(e.target.value)} />
            </label>
            <Button type="button" size="sm" variant="outline" disabled={!draft.trim() || busy} onClick={async () => {
              setBusy(true);
              try {
                const suggestion = await api.extractRequest(draft);
                setNewForm(prev => ({...prev, blanketsNeeded:String(suggestion.blanketsNeeded),
                  jacketsNeeded:String(suggestion.jacketsNeeded), urgency:suggestion.urgency, notes:draft}));
                setHint('Review counts and urgency before submitting. Urgency cues: ' + (suggestion.cues.join(', ') || 'none, medium suggested'));
              } catch (err) {setHint(err instanceof Error ? err.message : 'Check the request text');}
              finally {setBusy(false);}
            }}>Suggest fields</Button>
            <p role="status">{hint || 'Suggestions only. You control the final request.'}</p>
          </div>
          <div>
            <Label>Shelter Name *</Label>
            <Input
              value={newForm.shelterName}
              onChange={(e) => setNewForm({ ...newForm, shelterName: e.target.value })}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Location *</Label>
              <Input
                value={newForm.location}
                onChange={(e) => setNewForm({ ...newForm, location: e.target.value })}
                required
              />
            </div>
            <div>
              <Label>District</Label>
              <Select
                value={newForm.district}
                onChange={(e) => setNewForm({ ...newForm, district: e.target.value })}
              >
                {profile?.district && !['Central','North','East','West'].includes(profile.district) && <option>{profile.district}</option>}
                <option value="Central">Central</option>
                <option value="North">North</option>
                <option value="East">East</option>
                <option value="West">West</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Blankets</Label>
              <Input
                type="number"
                min={0}
                value={newForm.blanketsNeeded}
                onChange={(e) => setNewForm({ ...newForm, blanketsNeeded: e.target.value })}
              />
            </div>
            <div>
              <Label>Jackets</Label>
              <Input
                type="number"
                min={0}
                value={newForm.jacketsNeeded}
                onChange={(e) => setNewForm({ ...newForm, jacketsNeeded: e.target.value })}
              />
            </div>
            <div>
              <Label>Urgency</Label>
              <Select
                value={newForm.urgency}
                onChange={(e) =>
                  setNewForm({ ...newForm, urgency: e.target.value as UrgencyLevel })
                }
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </Select>
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea
              value={newForm.notes}
              onChange={(e) => setNewForm({ ...newForm, notes: e.target.value })}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
