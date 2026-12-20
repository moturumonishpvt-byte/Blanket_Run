import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { confirmSignIn, signIn } from 'aws-amplify/auth';
import { AlertCircle, ArrowLeft, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/layout/BrandMark';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Input, Label } from '../components/ui/FormControls';
import { useRole } from '../context/RoleContext';
import { ROLE_DEFAULT_ROUTE } from '../lib/auth';

export function LoginPage() {
  const navigate = useNavigate();
  const { isAuthenticated, isLoading, isConfigured, role, refreshSession, authError } = useRole();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [needsNewPassword, setNeedsNewPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isLoading && isAuthenticated && role) {
    return <Navigate to={ROLE_DEFAULT_ROUTE[role]} replace />;
  }

  if (import.meta.env.MODE === 'rehearsal') {
    return (
      <main className="min-h-screen bg-[#F5F8FC] px-4 py-12 text-[#102A43]">
        <section className="mx-auto max-w-lg space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <BrandMark showSubtitle />
          <h1 className="text-xl font-semibold">Choose a rehearsal account</h1>
          <p className="text-sm text-slate-600">Fictional data on this computer. Start with Admin to add a collection point. Use separate tabs to compare roles. Stopping the server clears the records.</p>
          <div className="grid grid-cols-2 gap-3">
            {['Admin', 'Donor A', 'Donor B', 'Shelter A', 'Shelter B', 'Volunteer A', 'Volunteer B'].map(name =>
              <Button key={name} variant="outline" onClick={async () => {
                await signIn({ username: name });
                await refreshSession();
              }}>{name}</Button>
            )}
          </div>
        </section>
      </main>
    );
  }

  const completeNavigation = async () => {
    const resolvedRole = await refreshSession();
    if (resolvedRole) {
      navigate(ROLE_DEFAULT_ROUTE[resolvedRole], { replace: true });
    } else {
      setError('Your account is authenticated, but no recognized Blanket Run group is assigned.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = needsCode || needsNewPassword
        ? await confirmSignIn({challengeResponse: needsCode ? code : newPassword})
        : await signIn({username: email.trim(), password});

      if (res.isSignedIn) {
        await completeNavigation();
      } else if (res.nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_TOTP_CODE') {
        setNeedsNewPassword(false);
        setNeedsCode(true);
        setPassword('');
        setNewPassword('');
      } else if (res.nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
        setNeedsNewPassword(true);
      } else {
        setError(`Additional sign-in step required: ${res.nextStep.signInStep}`);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F5F8FC] px-4 py-12 text-[#102A43]">
      <div className="mb-6 flex w-full max-w-md items-center justify-between">
        <Link to="/" className="focus:outline-none">
          <BrandMark showSubtitle />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#102A43]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to site
        </Link>
      </div>

      <Card className="w-full max-w-md">
        <CardHeader>
          <div>
            <CardTitle>
              {needsCode ? 'Authenticator verification' : needsNewPassword ? 'Set permanent password' : 'Sign in to Blanket Run'}
            </CardTitle>
            <CardDescription>
              {needsNewPassword
                ? 'Choose a new password for your admin-provisioned account.'
                : 'Authenticated access via AWS Cognito.'}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isConfigured && (
            <div className="flex items-start gap-2.5 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Cognito is not configured in this environment. Set{' '}
                <code>VITE_COGNITO_USER_POOL_ID</code>,{' '}
                <code>VITE_COGNITO_USER_POOL_CLIENT_ID</code>, and <code>VITE_AWS_REGION</code>.
              </span>
            </div>
          )}

          {(error || authError) && (
            <div className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D64545]" />
              <span>{error || authError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {needsCode ? (
              <label className="block text-sm">Authenticator code
                <Input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required
                  value={code} onChange={e => setCode(e.target.value)} />
              </label>
            ) : !needsNewPassword ? (
              <>
                <div>
                  <Label htmlFor="login-email">Email address</Label>
                  <Input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.org"
                    required
                    disabled={!isConfigured || submitting}
                  />
                </div>
                <div>
                  <Label htmlFor="login-password">Password</Label>
                  <Input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    required
                    disabled={!isConfigured || submitting}
                  />
                </div>
              </>
            ) : (
              <div>
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 10 characters with symbols"
                  required
                  disabled={submitting}
                />
              </div>
            )}

            <Button
              type="submit"
              className="w-full"
              loading={submitting}
              disabled={!isConfigured}
            >
              {needsCode ? 'Verify code' : needsNewPassword ? 'Confirm Password & Sign In' : 'Sign In'}
            </Button>
          </form>

          <div className="flex items-start gap-2 border-t border-[#EDF2F7] pt-4 text-[11px] text-[#64748B]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1762B5]" />
            <span>
              Public self-sign-up is disabled. Accounts and group permissions (Admins, Shelters,
              Volunteers, Donors) are provisioned by an operations administrator.
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
