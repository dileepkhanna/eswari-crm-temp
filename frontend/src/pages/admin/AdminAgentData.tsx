import { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Filter as FilterIcon, Loader2, Phone, Search, UserCheck, Trash2, Ban } from 'lucide-react';
import { toast } from 'sonner';
import TopBar from '@/components/layout/TopBar';
import { AgentProgressBadge, AgentProgressDialog } from '@/components/agent/AgentProgress';
import { FILTER_SELECT_CLASS as SELECT_CLASS, FilterChip, MonthAndRangeFilter, QuickDateSelect } from '@/components/agent/agentFilters';
import { Pagination } from '@/components/common/Pagination';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AgentDataService, STAGE_TABS, getApiError, getApiErrorSkipped, notifyAgentDataChanged, serviceFilterOptions,
  type AgentCompany, type AgentEntry, type AgentEntryList, type AgentEntryStatus, type AgentStage,
  type AssignableEmployee, type AssignResult, type SkippedRecord,
} from '@/services/agent-data.service';

const PAGE_SIZE = 50;
const MAX_ASSIGN = 2000;

type Selection = Record<number, { company_id: number; status: AgentEntryStatus }>;
type AssignTarget = { mode: 'selected'; groups: { companyId: number; ids: number[] }[] } | { mode: 'all'; companyId: number; available: number };

export default function AdminAgentData() {
  const [companies, setCompanies] = useState<AgentCompany[]>([]);
  const [agents, setAgents] = useState<{ id: number; name: string }[]>([]);
  const [data, setData] = useState<AgentEntryList | null>(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [stage, setStage] = useState<AgentStage | 'all'>('waiting');
  const [service, setService] = useState('all');
  const [company, setCompany] = useState('all');
  const [agent, setAgent] = useState('all');
  const [assignedTo, setAssignedTo] = useState('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterEmployees, setFilterEmployees] = useState<AssignableEmployee[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState<Selection>({});
  const [tracking, setTracking] = useState<AgentEntry | null>(null);

  // assign dialog
  const [assignTarget, setAssignTarget] = useState<AssignTarget | null>(null);
  const [employees, setEmployees] = useState<Record<number, AssignableEmployee[]>>({});
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [assignees, setAssignees] = useState<Record<number, string>>({});
  const [limit, setLimit] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [assignResult, setAssignResult] = useState<AssignResult | null>(null);
  const [assignError, setAssignError] = useState('');
  const [assignSkipped, setAssignSkipped] = useState<SkippedRecord[]>([]);

  // reject + delete dialogs
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    AgentDataService.getCompanies().then(setCompanies).catch(() => { /* filter stays empty */ });
    AgentDataService.getAgents().then(setAgents).catch(() => { /* filter stays empty */ });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => { setPage(1); setSelected({}); }, [debouncedSearch, stage, service, company, agent, assignedTo, dateFrom, dateTo]);

  // Employees to filter by: those of the chosen company (the list needs a company)
  useEffect(() => {
    setAssignedTo('all');
    if (company === 'all') { setFilterEmployees([]); return; }
    AgentDataService.getEmployees(Number(company)).then(setFilterEmployees).catch(() => setFilterEmployees([]));
  }, [company]);

  // A service picked for one company may not exist in another
  useEffect(() => { setService('all'); }, [company]);

  const serviceOptions = serviceFilterOptions(companies, company);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await AgentDataService.list({
        search: debouncedSearch,
        stage: stage === 'all' ? '' : stage,
        service: service === 'all' ? '' : service,
        company,
        created_by: agent,
        assigned_to: assignedTo,
        date_from: dateFrom,
        date_to: dateTo,
        page,
        page_size: PAGE_SIZE,
      });
      setData(res);
    } catch (err) {
      toast.error(getApiError(err, 'Could not load agent data.'));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, stage, service, company, agent, assignedTo, dateFrom, dateTo, page]);

  useEffect(() => { load(); }, [load]);

  // ── selection ──────────────────────────────────────────────
  const selectable = (e: AgentEntry) => e.status === 'new' || e.status === 'rejected';
  const selectableRows = useMemo(() => (data?.results ?? []).filter(selectable), [data]);
  const selectedIds = Object.keys(selected).map(Number);
  const allOnPageSelected = selectableRows.length > 0 && selectableRows.every((e) => selected[e.id]);

  const toggleOne = (e: AgentEntry) =>
    setSelected((prev) => {
      const next = { ...prev };
      if (next[e.id]) delete next[e.id];
      else next[e.id] = { company_id: e.company_id, status: e.status };
      return next;
    });

  const toggleAllOnPage = () =>
    setSelected((prev) => {
      const next = { ...prev };
      if (allOnPageSelected) selectableRows.forEach((e) => delete next[e.id]);
      else selectableRows.forEach((e) => { next[e.id] = { company_id: e.company_id, status: e.status }; });
      return next;
    });

  const allSelectedAreNew = selectedIds.length > 0 && selectedIds.every((id) => selected[id].status === 'new');
  const selectedCompanyIds = Array.from(new Set(selectedIds.map((id) => selected[id].company_id)));

  // ── assign ─────────────────────────────────────────────────
  // Each record can only go to an employee of the company the agent picked for it,
  // so a mixed selection is split into one group per company, each with its own employee list.
  const openAssign = (target: AssignTarget) => {
    setAssignTarget(target);
    setAssignees({});
    setLimit('');
    setAssignResult(null);
    setAssignError('');
    setAssignSkipped([]);
    setEmployees({});
    setEmployeesLoading(true);
    const companyIds = target.mode === 'selected' ? target.groups.map((g) => g.companyId) : [target.companyId];
    Promise.all(companyIds.map((id) => AgentDataService.getEmployees(id).then((list) => [id, list] as const)))
      .then((pairs) => setEmployees(Object.fromEntries(pairs)))
      .catch((err) => toast.error(getApiError(err, 'Could not load employees.')))
      .finally(() => setEmployeesLoading(false));
  };

  const openAssignSelected = () => {
    if (!allSelectedAreNew) { toast.error('Only waiting records can be assigned.'); return; }
    const groups = selectedCompanyIds.map((companyId) => ({
      companyId,
      ids: selectedIds.filter((id) => selected[id].company_id === companyId),
    }));
    openAssign({ mode: 'selected', groups });
  };

  const openAssignAll = () => {
    if (company === 'all' || !data) return;
    openAssign({ mode: 'all', companyId: Number(company), available: data.counts.waiting });
  };

  const assignGroups = assignTarget
    ? (assignTarget.mode === 'selected' ? assignTarget.groups.map((g) => g.companyId) : [assignTarget.companyId])
    : [];
  const allAssigneesChosen = assignGroups.length > 0 && assignGroups.every((id) => assignees[id]);
  const companyName = (id: number) => companies.find((c) => c.id === id)?.name ?? 'this company';

  const submitAssign = async () => {
    if (!assignTarget || !allAssigneesChosen) return;
    setAssigning(true);
    setAssignError('');
    setAssignSkipped([]);
    try {
      const results: AssignResult[] = [];
      const errors: string[] = [];
      const skipped: SkippedRecord[] = [];
      if (assignTarget.mode === 'selected') {
        for (const g of assignTarget.groups) {
          try {
            results.push(await AgentDataService.assign({ assigned_to: Number(assignees[g.companyId]), ids: g.ids }));
          } catch (err) {
            errors.push(`${companyName(g.companyId)}: ${getApiError(err, 'Could not assign these records.')}`);
            skipped.push(...getApiErrorSkipped(err));
          }
        }
      } else {
        try {
          results.push(await AgentDataService.assign({
            assigned_to: Number(assignees[assignTarget.companyId]),
            select_all: true,
            limit: limit ? Math.min(Math.max(parseInt(limit, 10) || 0, 1), MAX_ASSIGN) : undefined,
            search: debouncedSearch || undefined,
            service: service !== 'all' ? service : undefined,
            created_by: agent !== 'all' ? agent : undefined,
            date_from: dateFrom || undefined,
            date_to: dateTo || undefined,
          }));
        } catch (err) {
          errors.push(getApiError(err, 'Could not assign these records.'));
          skipped.push(...getApiErrorSkipped(err));
        }
      }

      if (results.length > 0) {
        const assigned = results.reduce((n, r) => n + r.assigned, 0);
        setAssignResult({
          message: `${assigned} record${assigned === 1 ? '' : 's'} assigned.${errors.length ? ` ${errors.length} group${errors.length === 1 ? '' : 's'} failed.` : ''}`,
          assigned,
          skipped: [...results.flatMap((r) => r.skipped), ...skipped],
        });
        setSelected({});
        notifyAgentDataChanged();
        load();
      }
      if (errors.length > 0) {
        setAssignError(errors.join(' '));
        setAssignSkipped(skipped);
      }
    } finally {
      setAssigning(false);
    }
  };
  // ── reject / delete ────────────────────────────────────────
  const handleReject = async () => {
    setBusy(true);
    try {
      const res = await AgentDataService.reject(selectedIds, rejectReason.trim());
      toast.success(res.message);
      setRejectOpen(false);
      setRejectReason('');
      setSelected({});
      notifyAgentDataChanged();
      load();
    } catch (err) {
      toast.error(getApiError(err, 'Could not reject these records.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      const res = await AgentDataService.bulkDelete(selectedIds);
      toast.success(res.message);
      setDeleteOpen(false);
      setSelected({});
      notifyAgentDataChanged();
      load();
    } catch (err) {
      toast.error(getApiError(err, 'Could not delete these records.'));
    } finally {
      setBusy(false);
    }
  };

  const hasFilters = !!(search || stage !== 'waiting' || service !== 'all' || company !== 'all' || agent !== 'all' || assignedTo !== 'all' || dateFrom || dateTo);
  // Waiting is this page's default view, so it doesn't count as an applied filter
  const activeFilterCount = [stage !== 'waiting', company !== 'all', service !== 'all', agent !== 'all', assignedTo !== 'all', !!(dateFrom || dateTo)].filter(Boolean).length;
  const clearFilters = () => { setSearch(''); setStage('waiting'); setService('all'); setCompany('all'); setAgent('all'); setAssignedTo('all'); setDateFrom(''); setDateTo(''); };
  const counts = data?.counts;
  const fmtDate = (iso: string) => format(new Date(iso), 'MMM dd, yyyy');
  const canAssignAll = stage === 'waiting' && company !== 'all' && (counts?.waiting ?? 0) > 0;

  return (
    <div className="min-h-screen">
      <TopBar title="Agent Data" subtitle="Data collected by agents. Assign it to employees to turn it into leads." />
      <div className="p-3 md:p-6 space-y-4">
        {/* One row, like the ASE Leads page: search + Filters (side panel) */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9 h-9 rounded-full text-sm"
              placeholder="Search name, phone or location"
              aria-label="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button
            variant={activeFilterCount > 0 ? 'default' : 'outline'}
            size="sm"
            className="h-9 px-3 text-xs gap-1.5 shrink-0"
            onClick={() => setFilterOpen(true)}
          >
            <FilterIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Filters</span>
            {activeFilterCount > 0 && (
              <span className="bg-white/25 text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">{activeFilterCount}</span>
            )}
          </Button>
        </div>

        {/* What is applied. The page opens on Waiting (the records to assign), so that chip shows by default. */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {stage !== 'all' && (
            <FilterChip
              label={`${STAGE_TABS.find((t) => t.value === stage)?.label ?? stage}${counts ? ` (${counts[stage]})` : ''}`}
              onClear={() => setStage('all')}
            />
          )}
          {stage === 'all' && <span className="text-muted-foreground">All statuses{counts ? ` (${counts.all})` : ''}</span>}
          {company !== 'all' && <FilterChip label={companies.find((c) => String(c.id) === company)?.name ?? 'Company'} onClear={() => setCompany('all')} />}
          {agent !== 'all' && <FilterChip label={`Agent: ${agents.find((a) => String(a.id) === agent)?.name ?? agent}`} onClear={() => setAgent('all')} />}
          {service !== 'all' && <FilterChip label={serviceOptions.find((s) => s.value === service)?.label ?? service} onClear={() => setService('all')} />}
          {assignedTo !== 'all' && (
            <FilterChip label={`To: ${filterEmployees.find((e) => String(e.id) === assignedTo)?.name ?? assignedTo}`} onClear={() => setAssignedTo('all')} />
          )}
          {(dateFrom || dateTo) && (
            <FilterChip label={`${dateFrom || '...'} to ${dateTo || '...'}`} onClear={() => { setDateFrom(''); setDateTo(''); }} />
          )}
          {activeFilterCount > 0 && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clearFilters}>Clear all</Button>
          )}
        </div>

        <Sheet open={filterOpen} onOpenChange={setFilterOpen}>
          <SheetContent className="w-full sm:max-w-md overflow-y-auto">
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                <FilterIcon className="w-5 h-5" />
                Advanced Filters
              </SheetTitle>
            </SheetHeader>
            <div className="mt-6 space-y-6">
              <QuickDateSelect dateFrom={dateFrom} dateTo={dateTo} setDateFrom={setDateFrom} setDateTo={setDateTo} />

              <div className="space-y-2">
                <label htmlFor="f-stage" className="text-sm font-medium">Status</label>
                <select id="f-stage" className={SELECT_CLASS} value={stage} onChange={(e) => setStage(e.target.value as AgentStage | 'all')}>
                  {STAGE_TABS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.value === 'all' ? 'All Status' : t.label}{counts ? ` (${counts[t.value]})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="f-company" className="text-sm font-medium">Company</label>
                <select id="f-company" className={SELECT_CLASS} value={company} onChange={(e) => setCompany(e.target.value)}>
                  <option value="all">All Companies</option>
                  {companies.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="f-service" className="text-sm font-medium">Service</label>
                <select id="f-service" className={SELECT_CLASS} value={service} onChange={(e) => setService(e.target.value)}>
                  <option value="all">All Services</option>
                  {serviceOptions.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="f-agent" className="text-sm font-medium">Agent</label>
                <select id="f-agent" className={SELECT_CLASS} value={agent} onChange={(e) => setAgent(e.target.value)}>
                  <option value="all">All Agents</option>
                  {agents.map((a) => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="f-assigned" className="text-sm font-medium">Assigned To</label>
                <select
                  id="f-assigned"
                  className={`${SELECT_CLASS} disabled:opacity-60`}
                  value={assignedTo}
                  disabled={company === 'all'}
                  onChange={(e) => setAssignedTo(e.target.value)}
                >
                  <option value="all">{company === 'all' ? 'Choose a company first' : 'Anyone'}</option>
                  {filterEmployees.map((emp) => <option key={emp.id} value={String(emp.id)}>{emp.label}</option>)}
                </select>
              </div>

              <MonthAndRangeFilter dateFrom={dateFrom} dateTo={dateTo} setDateFrom={setDateFrom} setDateTo={setDateTo} />

              <div className="flex gap-3 pt-4 border-t">
                <Button variant="outline" className="flex-1" onClick={clearFilters}>Clear All</Button>
                <Button className="flex-1" onClick={() => setFilterOpen(false)}>Apply & Close</Button>
              </div>
            </div>
          </SheetContent>
        </Sheet>
        {/* Action bar */}
        {(selectedIds.length > 0 || canAssignAll) && (
          <div className="glass-card rounded-2xl p-3 flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <>
                <span className="text-sm font-medium mr-2">{selectedIds.length} selected</span>
                <Button size="sm" onClick={openAssignSelected} disabled={!allSelectedAreNew}>
                  <UserCheck className="w-4 h-4 mr-1.5" />Assign
                </Button>
                <Button size="sm" variant="outline" onClick={() => setRejectOpen(true)} disabled={!allSelectedAreNew}>
                  <Ban className="w-4 h-4 mr-1.5" />Reject
                </Button>
                <Button size="sm" variant="outline" className="text-destructive" onClick={() => setDeleteOpen(true)}>
                  <Trash2 className="w-4 h-4 mr-1.5" />Delete
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected({})}>Clear selection</Button>
              </>
            )}
            {canAssignAll && selectedIds.length === 0 && (
              <Button size="sm" onClick={openAssignAll}>
                <UserCheck className="w-4 h-4 mr-1.5" />Assign all {counts?.waiting} waiting records{service !== 'all' ? ' with this service' : ''} of this company
              </Button>
            )}
          </div>
        )}

        {/* List */}
        {loading && !data ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
        ) : !data || data.results.length === 0 ? (
          <div className="glass-card rounded-2xl p-10 text-center text-muted-foreground">
            {hasFilters ? 'No records match these filters.' : 'No waiting records. New agent data will appear here.'}
          </div>
        ) : (
          <>
            <div className={`hidden xl:block glass-card rounded-2xl overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox aria-label="Select all on this page" checked={allOnPageSelected} onCheckedChange={toggleAllOnPage} disabled={selectableRows.length === 0} />
                    </TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Agent</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Assigned To</TableHead>
                    <TableHead>Added On</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.results.map((e) => (
                    <TableRow key={e.id} data-state={selected[e.id] ? 'selected' : undefined}>
                      <TableCell>
                        {selectable(e) && (
                          <Checkbox aria-label={`Select ${e.name}`} checked={!!selected[e.id]} onCheckedChange={() => toggleOne(e)} />
                        )}
                      </TableCell>
                      <TableCell className="font-medium">
                        {e.name}
                        {e.notes && <p className="text-xs text-muted-foreground font-normal max-w-[220px] truncate" title={e.notes}>{e.notes}</p>}
                      </TableCell>
                      <TableCell>{e.phone}</TableCell>
                      <TableCell>
                        {e.company_name}
                        {e.services_display?.length > 0 && (
                          <p className="text-xs text-muted-foreground max-w-[220px]">{e.services_display.join(', ')}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{e.location || '-'}</TableCell>
                      <TableCell className="text-muted-foreground">{e.created_by_name || '-'}</TableCell>
                      <TableCell>
                        <AgentProgressBadge entry={e} onClick={() => setTracking(e)} />
                        {e.status === 'rejected' && e.reject_reason && (
                          <p className="text-xs text-muted-foreground mt-1 max-w-[180px] whitespace-normal">{e.reject_reason}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{e.assigned_to_name || '-'}</TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">{fmtDate(e.created_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className={`xl:hidden grid gap-3 md:grid-cols-2 ${loading ? 'opacity-60' : ''}`}>
              {data.results.map((e) => (
                <div key={e.id} className="glass-card rounded-xl p-4 space-y-2">
                  <div className="flex items-start gap-3">
                    {selectable(e) ? (
                      <Checkbox className="mt-1" aria-label={`Select ${e.name}`} checked={!!selected[e.id]} onCheckedChange={() => toggleOne(e)} />
                    ) : <span className="w-4" />}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold truncate">{e.name}</p>
                        <AgentProgressBadge entry={e} onClick={() => setTracking(e)} className="shrink-0 max-w-[55%]" />
                      </div>
                      <a href={`tel:${e.phone}`} className="text-sm text-muted-foreground flex items-center gap-1"><Phone className="w-3.5 h-3.5" />{e.phone}</a>
                      <p className="text-xs text-muted-foreground mt-1">
                        {e.company_name}{e.location ? ` · ${e.location}` : ''} · by {e.created_by_name || 'agent'} · {fmtDate(e.created_at)}
                      </p>
                      {e.services_display?.length > 0 && (
                        <p className="text-xs mt-1">{e.services_display.join(', ')}</p>
                      )}
                      {e.assigned_to_name && <p className="text-xs mt-1">Assigned to <span className="font-medium">{e.assigned_to_name}</span></p>}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <Pagination currentPage={data.page} totalPages={data.total_pages} totalCount={data.count} onPageChange={setPage} loading={loading} pageSize={PAGE_SIZE} itemName="records" />
          </>
        )}
      </div>

      {/* Progress timeline */}
      <AgentProgressDialog entry={tracking} onOpenChange={(open) => { if (!open) setTracking(null); }} />

      {/* Assign dialog */}
      <Dialog open={!!assignTarget} onOpenChange={(open) => { if (!open && !assigning) setAssignTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign to an employee</DialogTitle>
            <DialogDescription>
              {assignTarget?.mode === 'selected'
                ? 'Each record can only go to an employee of the company the agent chose for it.'
                : `Waiting records for ${companyName(assignTarget?.companyId ?? 0)}, oldest first.`}
              {' '}Each record becomes a lead in that employee's Leads section.
            </DialogDescription>
          </DialogHeader>

          {assignResult ? (
            <div className="space-y-3" role="status">
              <p className="font-medium text-green-700">{assignResult.message}</p>
              {assignError && <p className="text-sm text-destructive" role="alert">{assignError}</p>}
              {assignResult.skipped.length > 0 && (
                <div>
                  <p className="text-sm font-medium mb-1">{assignResult.skipped.length} skipped</p>
                  <ul className="max-h-48 overflow-y-auto text-xs text-muted-foreground space-y-1 list-disc pl-5">
                    {assignResult.skipped.map((s) => <li key={s.id}>{s.name} ({s.phone}): {s.reason}</li>)}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {assignGroups.map((companyId) => {
                const list = employees[companyId] ?? [];
                const count = assignTarget?.mode === 'selected' ? assignTarget.groups.find((g) => g.companyId === companyId)?.ids.length : undefined;
                return (
                  <div key={companyId} className="space-y-1.5">
                    <Label htmlFor={`assignee-${companyId}`}>
                      {companyName(companyId)} employee{count !== undefined && <span className="text-xs text-muted-foreground"> ({count} record{count === 1 ? '' : 's'})</span>}
                    </Label>
                    <Select value={assignees[companyId] ?? ''} onValueChange={(v) => setAssignees((prev) => ({ ...prev, [companyId]: v }))} disabled={employeesLoading}>
                      <SelectTrigger id={`assignee-${companyId}`} aria-label={`${companyName(companyId)} employee`}>
                        <SelectValue placeholder={employeesLoading ? 'Loading...' : list.length === 0 ? 'No employees in this company' : 'Choose an employee'} />
                      </SelectTrigger>
                      <SelectContent>
                        {list.map((emp) => <SelectItem key={emp.id} value={String(emp.id)}>{emp.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
              {assignTarget?.mode === 'all' && (
                <div className="space-y-1.5">
                  <Label htmlFor="limit">How many? <span className="text-xs text-muted-foreground">(leave empty for all {Math.min(assignTarget.available, MAX_ASSIGN)})</span></Label>
                  <Input id="limit" type="number" min={1} max={Math.min(assignTarget.available, MAX_ASSIGN)} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="e.g. 50" />
                </div>
              )}
              {assignError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
                  {assignError}
                  {assignSkipped.length > 0 && (
                    <ul className="mt-1 text-xs list-disc pl-5">{assignSkipped.map((s) => <li key={s.id}>{s.name} ({s.phone}): {s.reason}</li>)}</ul>
                  )}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            {assignResult ? (
              <Button onClick={() => setAssignTarget(null)}>Done</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setAssignTarget(null)} disabled={assigning}>Cancel</Button>
                <Button onClick={submitAssign} disabled={!allAssigneesChosen || assigning}>
                  {assigning ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Assigning...</> : 'Assign'}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject dialog */}
      <Dialog open={rejectOpen} onOpenChange={(open) => { if (!busy) setRejectOpen(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {selectedIds.length} record{selectedIds.length === 1 ? '' : 's'}</DialogTitle>
            <DialogDescription>The agent will see these as rejected, with your reason.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="reason">Reason (optional)</Label>
            <Textarea id="reason" rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="e.g. Wrong number, not a real contact" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={handleReject} disabled={busy}>
              {busy ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Rejecting...</> : 'Reject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={deleteOpen} onOpenChange={(open) => { if (!busy) setDeleteOpen(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedIds.length} record{selectedIds.length === 1 ? '' : 's'}?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes them from the agents' lists as well. Deleting a rejected record lets the agent submit that number again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); handleDelete(); }} disabled={busy}>
              {busy ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
