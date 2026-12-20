import React from 'react';
import { cn } from '../../lib/utils';

type BadgeTone = 'neutral' | 'blue' | 'ice' | 'success' | 'warning' | 'danger' | 'navy';

const toneStyles: Record<BadgeTone, string> = {
  neutral: 'bg-[#F5F8FC] text-[#475569] border-[#DCE5EE]',
  blue: 'bg-[#EFF6FF] text-[#1762B5] border-[#BFDBFE]',
  ice: 'bg-[#F0F9FF] text-[#0C4A6E] border-[#70B7E8]/50',
  success: 'bg-[#ECFDF5] text-[#16845C] border-[#A7F3D0]',
  warning: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  danger: 'bg-[#FEF2F2] text-[#D64545] border-[#FECACA]',
  navy: 'bg-[#102A43] text-white border-[#102A43]',
};

const dotStyles: Record<BadgeTone, string> = {
  neutral: 'bg-[#94A3B8]',
  blue: 'bg-[#1762B5]',
  ice: 'bg-[#70B7E8]',
  success: 'bg-[#16845C]',
  warning: 'bg-[#E6A23C]',
  danger: 'bg-[#D64545]',
  navy: 'bg-[#70B7E8]',
};

export function Badge({
  tone = 'neutral',
  dot = false,
  className,
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap',
        toneStyles[tone],
        className
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full', dotStyles[tone])} />}
      {children}
    </span>
  );
}

export function UrgencyBadge({ urgency }: { urgency: 'critical' | 'high' | 'medium' | 'low' }) {
  const map = {
    critical: { tone: 'danger' as BadgeTone, label: 'Critical' },
    high: { tone: 'warning' as BadgeTone, label: 'High' },
    medium: { tone: 'blue' as BadgeTone, label: 'Medium' },
    low: { tone: 'neutral' as BadgeTone, label: 'Low' },
  };
  const cfg = map[urgency];
  return (
    <Badge tone={cfg.tone} dot>
      {cfg.label}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { tone: BadgeTone; label: string }> = {
    open: { tone: 'blue', label: 'Open' },
    claimed: { tone: 'warning', label: 'Claimed' },
    collected: { tone: 'ice', label: 'In Transit' },
    in_transit: { tone: 'ice', label: 'In Transit' },
    delivered: { tone: 'success', label: 'Delivered' },
    fulfilled: { tone: 'success', label: 'Fulfilled' },
    completed: { tone: 'success', label: 'Completed' },
    allocated: { tone: 'success', label: 'Allocated' },
    partially_allocated: { tone: 'blue', label: 'Partially Allocated' },
    reconciliation_needed: { tone: 'danger', label: 'Needs Review' },
    pending: { tone: 'warning', label: 'Pending' },
    proposed: { tone: 'warning', label: 'Awaiting Approval' },
    approved: { tone: 'blue', label: 'Approved' },
    resolved: { tone: 'success', label: 'Resolved' },
    released: { tone: 'neutral', label: 'Released' },
    partially_released: { tone: 'neutral', label: 'Partially Released' },
    cancelled: { tone: 'neutral', label: 'Cancelled' },
    conflict: { tone: 'danger', label: 'Conflict' },
    registered: { tone: 'blue', label: 'Registered' },
    available: { tone: 'success', label: 'Available' },
    on_task: { tone: 'warning', label: 'On Task' },
    offline: { tone: 'neutral', label: 'Offline' },
    active: { tone: 'success', label: 'Active' },
  };
  const cfg = map[status] || { tone: 'neutral' as BadgeTone, label: status.replace(/_/g, ' ') };
  return (
    <Badge tone={cfg.tone} dot>
      {cfg.label}
    </Badge>
  );
}
