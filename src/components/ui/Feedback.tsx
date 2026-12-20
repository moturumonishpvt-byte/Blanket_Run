import React from 'react';
import { AlertCircle, Inbox, Info } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './Button';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-[#E6EDF5]', className)} />;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[26px] font-semibold tracking-tight text-[#102A43] sm:text-[30px] leading-tight">
            {title}
          </h1>
          {import.meta.env.MODE === 'rehearsal' && <span className="inline-flex items-center gap-1 rounded border border-[#70B7E8]/50 bg-[#F0F9FF] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#1762B5]">
            Demo Data
          </span>}
        </div>
        {subtitle && <p className="mt-1 text-sm text-[#64748B]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  accent = 'blue',
  footer,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: 'blue' | 'navy' | 'success' | 'warning' | 'danger';
  footer?: React.ReactNode;
}) {
  const accentBg = {
    blue: 'bg-[#EFF6FF] text-[#1762B5]',
    navy: 'bg-[#EEF2F6] text-[#102A43]',
    success: 'bg-[#ECFDF5] text-[#16845C]',
    warning: 'bg-[#FFFBEB] text-[#B45309]',
    danger: 'bg-[#FEF2F2] text-[#D64545]',
  }[accent];

  return (
    <div className="flex flex-col justify-between rounded-lg border border-[#DCE5EE] bg-white p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#64748B]">{label}</p>
          <p className="mt-2 text-[30px] font-semibold leading-none tracking-tight text-[#102A43] tabular-nums">
            {value}
          </p>
          {sublabel && <p className="mt-2 text-xs text-[#64748B]">{sublabel}</p>}
        </div>
        <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md', accentBg)}>
          <Icon className="h-[18px] w-[18px]" />
        </div>
      </div>
      {footer && <div className="mt-3.5 border-t border-[#EDF2F7] pt-3 text-xs">{footer}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-white px-6 py-12 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#F5F8FC] text-[#64748B]">
        <Icon className="h-5 w-5" />
      </div>
      <h4 className="text-sm font-semibold text-[#102A43]">{title}</h4>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#64748B]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-[#FECACA] bg-[#FEF2F2]/60 px-6 py-10 text-center">
      <AlertCircle className="mb-2.5 h-6 w-6 text-[#D64545]" />
      <h4 className="text-sm font-semibold text-[#102A43]">Unable to load live operations data</h4>
      <p className="mt-1 max-w-md text-xs text-[#64748B]">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          Retry request
        </Button>
      )}
    </div>
  );
}

export function DemoNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-md border border-[#70B7E8]/40 bg-[#F0F9FF] text-[#0C4A6E]',
        compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2.5 text-xs'
      )}
    >
      <Info className="h-3.5 w-3.5 shrink-0 text-[#1762B5]" />
      <span>
        <strong>DEMO Environment:</strong> All shelters, donors, depots, and counts are seeded
        demonstration data synced with the live backend API.
      </span>
    </div>
  );
}
