import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardList, Clock, CheckCircle2, XCircle, CalendarPlus, PlusCircle, Loader2 } from 'lucide-react';
import TopBar from '@/components/layout/TopBar';
import StatCard from '@/components/dashboard/StatCard';
import AnnouncementBanner from '@/components/announcements/AnnouncementBanner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContextDjango';
import { AgentDataService, getApiError, type AgentStage, type AgentStats } from '@/services/agent-data.service';
import { STAGE_NAMES } from '@/components/agent/AgentProgress';

export default function AgentDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [stats, setStats] = useState<AgentStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    AgentDataService.stats()
      .then((data) => { if (!cancelled) setStats(data); })
      .catch((err) => { if (!cancelled) setError(getApiError(err, 'Could not load your numbers.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="min-h-screen">
      <TopBar title="Agent Dashboard" subtitle={`Welcome back, ${user?.name || 'Agent'}!`} />
      <div className="p-4 md:p-6 space-y-4 md:space-y-6">
        <AnnouncementBanner userRole="agent" maxDisplay={2} />
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : error ? (
          <div className="glass-card rounded-2xl p-6 text-center text-destructive">{error}</div>
        ) : stats && (
          <>
            {/* 2 per row on phones (Total spans the row), 3 on tablets and small laptops, 5 on wide screens */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
              <div className="col-span-2 sm:col-span-1 min-w-0">
                <StatCard title="Total" value={stats.total} icon={ClipboardList} iconColor="bg-primary" href="/agent/my-data" />
              </div>
              <StatCard title="Today" value={stats.today} icon={CalendarPlus} iconColor="bg-blue-500" delay={50} />
              <StatCard title="Waiting" value={stats.new} icon={Clock} iconColor="bg-yellow-500" delay={100} href="/agent/my-data" />
              <StatCard title="Assigned" value={stats.assigned} icon={CheckCircle2} iconColor="bg-green-500" delay={150} href="/agent/my-data" />
              <StatCard title="Rejected" value={stats.rejected} icon={XCircle} iconColor="bg-red-500" delay={200} href="/agent/my-data" />
            </div>

            {stats.progress && stats.assigned > 0 && (
              <div className="glass-card rounded-2xl p-4 md:p-6">
                <h3 className="text-lg font-semibold text-foreground mb-1">After assignment</h3>
                <p className="text-xs text-muted-foreground mb-4">
                  Where your assigned records are now. Open My Data and tap a status to see the full timeline.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
                  {(['lead', 'task', 'done', 'closed', 'removed'] as AgentStage[]).map((stage) => (
                    <button
                      key={stage}
                      type="button"
                      onClick={() => navigate('/agent/my-data')}
                      className="rounded-xl border bg-background/60 p-3 text-left hover:bg-muted/50 transition-colors"
                    >
                      <p className="text-2xl font-bold">{stats.progress?.[stage] ?? 0}</p>
                      <p className="text-xs text-muted-foreground">{STAGE_NAMES[stage]}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="glass-card rounded-2xl p-4 md:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h3 className="text-lg font-semibold text-foreground">By Company</h3>
                <Button size="sm" className="h-10 sm:h-9" onClick={() => navigate('/agent/my-data?add=1')}>
                  <PlusCircle className="w-4 h-4 mr-2" />
                  Add Data
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                {stats.by_company.map((c) => (
                  <div key={c.company_id} className="rounded-xl border bg-background/60 p-4">
                    <p className="font-medium text-foreground">{c.company_name}</p>
                    <p className="text-3xl font-bold mt-1">{c.total}</p>
                    <p className="text-xs text-muted-foreground mt-2">
                      {c.new} waiting · {c.assigned} assigned · {c.rejected} rejected
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {stats.total === 0 && (
              <div className="glass-card rounded-2xl p-6 text-center space-y-3">
                <p className="text-muted-foreground">You haven't added any data yet.</p>
                <Button onClick={() => navigate('/agent/my-data?add=1')}>Add your first record</Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
