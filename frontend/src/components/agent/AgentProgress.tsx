import { format } from 'date-fns';
import { Check, Circle, Clock, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import type { AgentEntry, AgentStage, AgentProgressStep } from '@/services/agent-data.service';

const STAGE_STYLE: Record<AgentStage, string> = {
  waiting: 'bg-yellow-50 text-yellow-700 border-yellow-300',
  rejected: 'bg-red-50 text-red-700 border-red-300',
  lead: 'bg-blue-50 text-blue-700 border-blue-300',
  task: 'bg-indigo-50 text-indigo-700 border-indigo-300',
  done: 'bg-green-50 text-green-700 border-green-300',
  closed: 'bg-gray-100 text-gray-700 border-gray-300',
  removed: 'bg-gray-100 text-gray-600 border-gray-300',
};

/** Short names for the stages, used in the dashboard and legend. */
export const STAGE_NAMES: Record<AgentStage, string> = {
  waiting: 'Waiting for admin',
  rejected: 'Rejected',
  lead: 'Lead stage',
  task: 'Task / loan in progress',
  done: 'Completed',
  closed: 'Closed / not interested',
  removed: 'Lead removed',
};

interface BadgeProps {
  entry: AgentEntry;
  onClick?: () => void;
  className?: string;
}

/** Current stage of a record, e.g. "Lead · Hot" or "Task · Site Visit". Clickable to open the timeline. */
export function AgentProgressBadge({ entry, onClick, className }: BadgeProps) {
  const p = entry.progress;
  const content = (
    <>
      <span className="truncate">{p.label}</span>
    </>
  );
  const cls = cn(
    'inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
    STAGE_STYLE[p.stage] ?? STAGE_STYLE.waiting,
    className,
  );
  if (!onClick) return <span className={cls}>{content}</span>;
  return (
    <button type="button" onClick={onClick} className={cn(cls, 'hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary')}
      aria-label={`${p.label}. Show progress for ${entry.name}`}>
      {content}
    </button>
  );
}

function StepIcon({ step }: { step: AgentProgressStep }) {
  const base = 'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2';
  if (step.state === 'todo') return <span className={cn(base, 'border-muted-foreground/30 bg-background')}><Circle className="h-2.5 w-2.5 text-muted-foreground/40" /></span>;
  if (step.state === 'active') return <span className={cn(base, 'border-indigo-500 bg-indigo-50')}><Clock className="h-3.5 w-3.5 text-indigo-600" /></span>;
  if (step.state === 'closed') return <span className={cn(base, 'border-gray-400 bg-gray-100')}><X className="h-3.5 w-3.5 text-gray-600" /></span>;
  return <span className={cn(base, 'border-green-500 bg-green-50')}><Check className="h-3.5 w-3.5 text-green-600" /></span>;
}

interface DialogProps {
  entry: AgentEntry | null;
  onOpenChange: (open: boolean) => void;
}

/** Timeline of everything that happened to a record, from submission to task completion. */
export function AgentProgressDialog({ entry, onOpenChange }: DialogProps) {
  const p = entry?.progress;
  return (
    <Dialog open={!!entry} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="break-words">{entry?.name}</DialogTitle>
          <DialogDescription>
            {entry?.phone} · {entry?.company_name}
          </DialogDescription>
        </DialogHeader>
        {entry && p && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Now:</span>
              <AgentProgressBadge entry={entry} />
            </div>
            <ol className="relative space-y-0" aria-label="Progress">
              {p.steps.map((step, i) => {
                const last = i === p.steps.length - 1;
                return (
                  <li key={`${step.key}-${i}`} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <StepIcon step={step} />
                      {!last && <span className={cn('w-0.5 flex-1 min-h-[16px]', step.done ? 'bg-green-300' : 'bg-muted')} />}
                    </div>
                    <div className={cn('pb-4 min-w-0', last && 'pb-0')}>
                      <p className={cn('text-sm font-medium', step.state === 'todo' && 'text-muted-foreground')}>{step.label}</p>
                      {step.detail && <p className="text-xs text-muted-foreground break-words">{step.detail}</p>}
                      {step.date && (
                        <p className="text-xs text-muted-foreground">{format(new Date(step.date), 'MMM dd, yyyy · h:mm a')}</p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            <p className="text-xs text-muted-foreground">
              This updates as the team works on the lead. You see the status only, not their notes.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
