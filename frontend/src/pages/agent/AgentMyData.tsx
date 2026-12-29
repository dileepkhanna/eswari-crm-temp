import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { Filter as FilterIcon, Loader2, Pencil, Phone, PlusCircle, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import TopBar from '@/components/layout/TopBar';
import { FILTER_SELECT_CLASS as SELECT_CLASS, FilterChip, MonthAndRangeFilter, QuickDateSelect } from '@/components/agent/agentFilters';
import { AgentProgressBadge, AgentProgressDialog } from '@/components/agent/AgentProgress';
import AgentAddDataForm from '@/components/agent/AgentAddDataForm';
import { Pagination } from '@/components/common/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AgentDataService, STAGE_TABS, getApiError, serviceFilterOptions,
  type AgentCompany, type AgentEntry, type AgentEntryList, type AgentStage,
} from '@/services/agent-data.service';

const PAGE_SIZE = 25;

export default function AgentMyData() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filterOpen, setFilterOpen] = useState(false);
  // Links like /agent/my-data?add=1 open the Add Data dialog straight away
  const [addOpen, setAddOpen] = useState(searchParams.get('add') === '1');
  const [reloadKey, setReloadKey] = useState(0);
  const [companies, setCompanies] = useState<AgentCompany[]>([]);
  const [data, setData] = useState<AgentEntryList | null>(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [stage, setStage] = useState<AgentStage | 'all'>('all');
  const [service, setService] = useState('all');
  const [company, setCompany] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [editing, setEditing] = useState<AgentEntry | null>(null);
  const [editForm, setEditForm] = useState({ name: '', phone: '', location: '', email: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<AgentEntry | null>(null);
  const [tracking, setTracking] = useState<AgentEntry | null>(null);

  useEffect(() => {
    AgentDataService.getCompanies().then(setCompanies).catch(() => { /* filter just stays empty */ });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  // Any filter change goes back to the first page
  useEffect(() => { setPage(1); }, [debouncedSearch, stage, service, company, dateFrom, dateTo]);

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
        date_from: dateFrom,
        date_to: dateTo,
        page,
        page_size: PAGE_SIZE,
      });
      setData(res);
    } catch (err) {
      toast.error(getApiError(err, 'Could not load your data.'));
    } finally {
      setLoading(false);
    }
    // reloadKey is bumped after records are added, to force a refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, stage, service, company, dateFrom, dateTo, page, reloadKey]);

  useEffect(() => { load(); }, [load]);

  const handleAddOpenChange = (open: boolean) => {
    setAddOpen(open);
    if (!open && searchParams.has('add')) {
      const next = new URLSearchParams(searchParams);
      next.delete('add');
      setSearchParams(next, { replace: true });
    }
  };

  // After adding records, show them from the first page of the unfiltered list
  const handleAdded = () => {
    setStage('all');
    setPage(1);
    setReloadKey((k) => k + 1);
  };

  const openEdit = (entry: AgentEntry) => {
    setEditing(entry);
    setEditForm({ name: entry.name, phone: entry.phone, location: entry.location, email: entry.email, notes: entry.notes });
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editForm.name.trim() || !editForm.phone.trim()) { toast.error('Name and phone are required.'); return; }
    setSaving(true);
    try {
      await AgentDataService.update(editing.id, {
        name: editForm.name.trim(),
        phone: editForm.phone.trim(),
        location: editForm.location.trim(),
        email: editForm.email.trim(),
        notes: editForm.notes.trim(),
      });
      toast.success('Record updated.');
      setEditing(null);
      load();
    } catch (err) {
      toast.error(getApiError(err, 'Could not update this record.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await AgentDataService.remove(deleting.id);
      toast.success('Record deleted.');
      setDeleting(null);
      load();
    } catch (err) {
      toast.error(getApiError(err, 'Could not delete this record.'));
      setDeleting(null);
    }
  };

  const hasFilters = !!(search || stage !== 'all' || service !== 'all' || company !== 'all' || dateFrom || dateTo);
  const activeFilterCount = [stage !== 'all', company !== 'all', service !== 'all', !!(dateFrom || dateTo)].filter(Boolean).length;
  const clearFilters = () => {
    setSearch(''); setStage('all'); setService('all'); setCompany('all'); setDateFrom(''); setDateTo('');
  };
  const counts = data?.counts;
  const fmtDate = (iso: string) => format(new Date(iso), 'MMM dd, yyyy');

  const RowActions = ({ entry }: { entry: AgentEntry }) =>
    entry.status === 'new' ? (
      <div className="flex gap-1">
        {/* 40px tap targets on touch screens, compact in the desktop table */}
        <Button variant="ghost" size="icon" className="h-10 w-10 lg:h-8 lg:w-8" aria-label={`Edit ${entry.name}`} onClick={() => openEdit(entry)}>
          <Pencil className="w-4 h-4" />
        </Button>
        <Button variant="ghost" size="icon" className="h-10 w-10 lg:h-8 lg:w-8 text-destructive" aria-label={`Delete ${entry.name}`} onClick={() => setDeleting(entry)}>
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>
    ) : null;

  return (
    <div className="min-h-screen">
      <TopBar title="My Data" subtitle="Add data and track what happened to everything you submitted" />
      <div className="p-3 md:p-6 space-y-4">
        {/* One row, like the employee leads pages: search, Filters (side panel), Add Data */}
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
          <Button size="sm" className="h-9 shrink-0" onClick={() => setAddOpen(true)}>
            <PlusCircle className="w-4 h-4 mr-1.5" />
            Add Data
          </Button>
        </div>

        {/* Active filters, shown only when something is applied */}
        {activeFilterCount > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {stage !== 'all' && <FilterChip label={STAGE_TABS.find((t) => t.value === stage)?.label ?? stage} onClear={() => setStage('all')} />}
            {company !== 'all' && <FilterChip label={companies.find((c) => String(c.id) === company)?.name ?? 'Company'} onClear={() => setCompany('all')} />}
            {service !== 'all' && <FilterChip label={serviceOptions.find((s) => s.value === service)?.label ?? service} onClear={() => setService('all')} />}
            {(dateFrom || dateTo) && (
              <FilterChip label={`${dateFrom || '...'} to ${dateTo || '...'}`} onClear={() => { setDateFrom(''); setDateTo(''); }} />
            )}
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clearFilters}>Clear all</Button>
          </div>
        )}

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

              {/* Status */}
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

              {/* Company */}
              <div className="space-y-2">
                <label htmlFor="f-company" className="text-sm font-medium">Company</label>
                <select id="f-company" className={SELECT_CLASS} value={company} onChange={(e) => setCompany(e.target.value)}>
                  <option value="all">All Companies</option>
                  {companies.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                </select>
              </div>

              {/* Service */}
              <div className="space-y-2">
                <label htmlFor="f-service" className="text-sm font-medium">Service</label>
                <select id="f-service" className={SELECT_CLASS} value={service} onChange={(e) => setService(e.target.value)}>
                  <option value="all">All Services</option>
                  {serviceOptions.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>

              <MonthAndRangeFilter dateFrom={dateFrom} dateTo={dateTo} setDateFrom={setDateFrom} setDateTo={setDateTo} />

              {/* Actions */}
              <div className="flex gap-3 pt-4 border-t">
                <Button variant="outline" className="flex-1" onClick={clearFilters}>Clear All</Button>
                <Button className="flex-1" onClick={() => setFilterOpen(false)}>Apply & Close</Button>
              </div>
            </div>
          </SheetContent>
        </Sheet>
        {/* List */}
        {loading && !data ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
        ) : !data || data.results.length === 0 ? (
          <div className="glass-card rounded-2xl p-10 text-center text-muted-foreground">
            {hasFilters ? 'No records match these filters.' : (
              <div className="space-y-3">
                <p>You have not added any data yet.</p>
                <Button onClick={() => setAddOpen(true)}>Add your first record</Button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Table on laptops and up; tablets and phones get cards (the table needs ~1000px) */}
            <div className={`hidden lg:block glass-card rounded-2xl overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Contact</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Added On</TableHead>
                    <TableHead className="w-24">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {/* responsive.css keeps table cells on one line, so the text blocks below opt back into wrapping */}
                  {data.results.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="!whitespace-normal max-w-[240px]">
                        <p className="font-medium break-words">{e.name}</p>
                        <p className="text-xs text-muted-foreground">{e.phone}</p>
                      </TableCell>
                      <TableCell className="!whitespace-normal max-w-[280px]">
                        <p>{e.company_name}</p>
                        {e.services_display?.length > 0 && (
                          <p className="text-xs text-muted-foreground">{e.services_display.join(', ')}</p>
                        )}
                        {e.location && <p className="text-xs text-muted-foreground">{e.location}</p>}
                      </TableCell>
                      <TableCell className="!whitespace-normal max-w-[240px]">
                        <AgentProgressBadge entry={e} onClick={() => setTracking(e)} />
                        {e.assigned_to_name && (
                          <p className="text-xs text-muted-foreground mt-1">to {e.assigned_to_name}</p>
                        )}
                        {e.status === 'rejected' && e.reject_reason && (
                          <p className="text-xs text-muted-foreground mt-1">{e.reject_reason}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">{fmtDate(e.created_at)}</TableCell>
                      <TableCell><RowActions entry={e} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Cards: one column on phones, two on tablets */}
            <div className={`lg:hidden grid gap-3 sm:grid-cols-2 ${loading ? 'opacity-60' : ''}`}>
              {data.results.map((e) => (
                <div key={e.id} className="glass-card rounded-xl p-4 space-y-2 min-w-0 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold break-words">{e.name}</p>
                      <a href={`tel:${e.phone}`} className="text-sm text-muted-foreground inline-flex items-center gap-1 py-2 -my-1.5">
                        <Phone className="w-3.5 h-3.5" />{e.phone}
                      </a>
                    </div>
                  </div>
                  <AgentProgressBadge entry={e} onClick={() => setTracking(e)} className="self-start py-1.5" />
                  <p className="text-xs text-muted-foreground">
                    {e.company_name}{e.location ? ` · ${e.location}` : ''} · {fmtDate(e.created_at)}
                  </p>
                  {e.services_display?.length > 0 && (
                    <p className="text-xs">{e.services_display.join(', ')}</p>
                  )}
                  {e.assigned_to_name && <p className="text-xs">Assigned to <span className="font-medium">{e.assigned_to_name}</span></p>}
                  {e.status === 'rejected' && e.reject_reason && <p className="text-xs text-muted-foreground break-words">{e.reject_reason}</p>}
                  {e.notes && <p className="text-xs text-muted-foreground line-clamp-2 break-words">{e.notes}</p>}
                  <div className="mt-auto -ml-2"><RowActions entry={e} /></div>
                </div>
              ))}
            </div>

            <Pagination
              currentPage={data.page}
              totalPages={data.total_pages}
              totalCount={data.count}
              onPageChange={setPage}
              loading={loading}
              pageSize={PAGE_SIZE}
              itemName="records"
            />
          </>
        )}
      </div>

      {/* Progress timeline */}
      <AgentProgressDialog entry={tracking} onOpenChange={(open) => { if (!open) setTracking(null); }} />

      {/* Add Data dialog */}
      <Dialog open={addOpen} onOpenChange={handleAddOpenChange}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Data</DialogTitle>
            <DialogDescription>
              Add contacts for ASE Technologies, Eswari Group or Eswari Capital. You can keep adding, then close this window.
            </DialogDescription>
          </DialogHeader>
          <AgentAddDataForm onAdded={handleAdded} />
        </DialogContent>
      </Dialog>

      {/* Edit dialog */}
      <Dialog open={!!editing} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit record</DialogTitle>
            <DialogDescription>{editing?.company_name}. You can change a record until the admin processes it.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Name</Label>
              <Input id="edit-name" value={editForm.name} maxLength={100} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-phone">Phone</Label>
              <Input id="edit-phone" value={editForm.phone} maxLength={20} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-location">Location</Label>
                <Input id="edit-location" value={editForm.location} onChange={(e) => setEditForm({ ...editForm, location: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-email">Email</Label>
                <Input id="edit-email" type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-notes">Notes</Label>
              <Textarea id="edit-notes" rows={3} value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Saving...</> : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this record?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.name} ({deleting?.phone}) will be removed. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
