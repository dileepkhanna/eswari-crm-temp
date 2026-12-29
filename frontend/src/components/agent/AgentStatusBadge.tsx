import { cn } from '@/lib/utils';
import type { AgentEntryStatus } from '@/services/agent-data.service';

const STYLES: Record<AgentEntryStatus, { label: string; className: string }> = {
  new: { label: 'Waiting', className: 'bg-yellow-50 text-yellow-700 border-yellow-300' },
  assigned: { label: 'Assigned', className: 'bg-green-50 text-green-700 border-green-300' },
  rejected: { label: 'Rejected', className: 'bg-red-50 text-red-700 border-red-300' },
};

export default function AgentStatusBadge({ status, className }: { status: AgentEntryStatus; className?: string }) {
  const style = STYLES[status] ?? STYLES.new;
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium', style.className, className)}>
      {style.label}
    </span>
  );
}
