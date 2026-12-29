import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import TopBar from '@/components/layout/TopBar';
import { useCapital } from '@/contexts/CapitalCustomerContext';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/common/Pagination';
import { Plus, Trash2, Edit, RefreshCw, Upload, Download } from 'lucide-react';
import { CapitalLead, capitalFilterService, capitalLeadService } from '@/services/capital.service';
import {
  AdvancedFilterSheet, FilterToolbar, activeParams, buildChips, useFilterValues, type FilterField,
} from '@/components/common/AdvancedFilters';
import { getApiError } from '@/services/agent-data.service';
import CapitalLeadModal from '@/components/capital/CapitalLeadModal';
import * as XLSX from 'xlsx';

const STATUS_COLORS: Record<string, string> = {
  new: 'bg-blue-100 text-blue-700', hot: 'bg-red-100 text-red-700',
  warm: 'bg-yellow-100 text-yellow-700', cold: 'bg-sky-100 text-sky-700',
  not_interested: 'bg-gray-100 text-gray-700', reminder: 'bg-purple-100 text-purple-700',
};

const PAGE_SIZE = 50;

const STATUS_OPTIONS = [
  { value: 'new', label: 'New' }, { value: 'hot', label: 'Hot' }, { value: 'warm', label: 'Warm' },
  { value: 'cold', label: 'Cold' }, { value: 'not_interested', label: 'Not Interested' }, { value: 'reminder', label: 'Reminder' },
];
const FOLLOW_UP_OPTIONS = [
  { value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Upcoming' }, { value: 'none', label: 'No follow-up set' },
];
/** 'customer_conversion' -> 'Customer Conversion' */
const prettySource = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());

// Filter values, keyed by API param name ('' = not filtered)
const LEAD_FILTERS = {
  status: '', source: '', follow_up: '', assigned_to: '', created_by: '', date_from: '', date_to: '',
};

export default function AdminCapitalLeads() {
  // The shared Capital context has no leads, so this page loads them itself.
  const { employees, currentUserId, currentUserRole } = useCapital();
  const [leads, setLeads] = useState<CapitalLead[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const { values: filters, set: setFilter, clear: clearFilters } = useFilterValues(LEAD_FILTERS);
  const [sources, setSources] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<CapitalLead | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  // Search + every filter, as sent to the server. Any change goes back to page 1.
  const query = useMemo<Record<string, string>>(() => ({ ...activeParams(filters), search: debouncedSearch }), [filters, debouncedSearch]);
  useEffect(() => { setPage(1); }, [query]);

  useEffect(() => {
    capitalFilterService.leadOptions().then((r) => setSources(r.sources || [])).catch(() => { /* Source dropdown stays empty */ });
  }, []);

  const refreshLeads = useCallback(async () => {
    setLoadingLeads(true);
    try {
      const res = await capitalLeadService.list({
        page,
        page_size: PAGE_SIZE,
        ...activeParams(query),
      });
      const rows: CapitalLead[] = Array.isArray(res) ? res : res?.results || [];
      setLeads(rows);
      setTotalCount(Array.isArray(res) ? rows.length : res?.count ?? rows.length);
    } catch (err) {
      toast.error(getApiError(err, 'Could not load leads.'));
    } finally {
      setLoadingLeads(false);
    }
  }, [page, query]);

  useEffect(() => { refreshLeads(); }, [refreshLeads]);

  const filtered = leads; // search and filters are applied by the server

  const isEmployee = currentUserRole === 'employee';
  const peopleOptions = employees.map((e) => ({ value: String(e.id), label: e.name }));
  const filterFields: FilterField[] = [
    { key: 'status', label: 'Lead Status', allLabel: 'All Status', options: STATUS_OPTIONS },
    { key: 'source', label: 'Source', allLabel: 'All Sources', options: sources.map((s) => ({ value: s, label: prettySource(s) })) },
    { key: 'follow_up', label: 'Follow-up', allLabel: 'Any Follow-up', options: FOLLOW_UP_OPTIONS },
    // Employees only see their own leads, so these two would offer nothing
    { key: 'assigned_to', label: 'Assigned To', allLabel: 'All Assignees', options: peopleOptions, hidden: isEmployee },
    { key: 'created_by', label: 'Added By', allLabel: 'Anyone', options: peopleOptions, hidden: isEmployee },
  ];
  const chips = buildChips(filterFields, filters, setFilter, 'Added');
  const clearAll = () => { clearFilters(); setSearch(''); };

  const addLead = async (data: Partial<CapitalLead>) => {
    try {
      await capitalLeadService.create(data);
      toast.success('Lead added');
      await refreshLeads();
    } catch (err) {
      toast.error(getApiError(err, 'Could not add this lead.'));
    }
  };

  const updateLead = async (id: string, data: Partial<CapitalLead>) => {
    try {
      await capitalLeadService.update(id, data);
      toast.success('Lead updated');
      await refreshLeads();
    } catch (err) {
      toast.error(getApiError(err, 'Could not update this lead.'));
    }
  };

  const deleteLead = async (id: string) => {
    try {
      await capitalLeadService.delete(id);
      toast.success('Lead deleted');
      await refreshLeads();
    } catch (err) {
      toast.error(getApiError(err, 'Could not delete this lead.'));
    }
  };

  const bulkImportLeads = async (rows: any[]) => {
    try {
      await capitalLeadService.bulkImport(rows);
      toast.success('Leads imported');
      await refreshLeads();
    } catch (err) {
      toast.error(getApiError(err, 'Could not import these leads.'));
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this lead?')) return;
    await deleteLead(id);
  };

  const handleExport = async () => {
    let rows: CapitalLead[];
    try {
      // Every lead matching the current search + filters, not only this page
      const res = await capitalLeadService.list({ ...activeParams(query), page_size: 10000 });
      rows = Array.isArray(res) ? res : res?.results || [];
    } catch (err) {
      toast.error(getApiError(err, 'Could not export leads.'));
      return;
    }
    const data = rows.map(l => ({ Name: l.name, Phone: l.phone, Email: l.email, Status: l.status, Source: l.source, Address: l.address, Notes: l.description, 'Assigned To': l.assigned_to_name }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Leads');
    XLSX.writeFile(wb, `capital-leads-${new Date().toISOString().slice(0,10)}.xlsx`);
    toast.success(`Exported ${data.length} leads`);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const wb = XLSX.read(new Uint8Array(ev.target?.result as ArrayBuffer), { type: 'array' });
      const rows: any[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      await bulkImportLeads(rows.map(r => ({ name: r['Name'] || '', phone: String(r['Phone'] || ''), email: r['Email'] || '', address: r['Address'] || '', status: r['Status'] || 'new', source: r['Source'] || 'website', description: r['Notes'] || '' })));
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  return (
    <div className="min-h-screen">
      <TopBar title="Eswari Capital — Leads" subtitle="View and manage all leads" />
      <div className="p-4 md:p-6 space-y-4">
        <FilterToolbar
          search={search}
          onSearch={setSearch}
          placeholder="Search name, phone, email, address..."
          chips={chips}
          onOpenFilters={() => setFilterOpen(true)}
          onClearAll={clearAll}
          actions={(
            <>
              <label className="cursor-pointer">
                <input type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImport} />
                <span className="inline-flex items-center gap-1 px-3 h-9 border rounded-full text-sm hover:bg-muted cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /><span className="hidden sm:inline">Import</span>
                </span>
              </label>
              <Button variant="outline" size="sm" className="rounded-full h-9" onClick={handleExport}>
                <Download className="w-3.5 h-3.5 sm:mr-1" /><span className="hidden sm:inline">Export ({totalCount})</span>
              </Button>
              <Button variant="outline" size="sm" className="rounded-full h-9" onClick={refreshLeads} aria-label="Refresh">
                <RefreshCw className="w-3.5 h-3.5" />
              </Button>
              <Button size="sm" className="rounded-full h-9" onClick={() => { setEditing(null); setIsModalOpen(true); }}>
                <Plus className="w-3.5 h-3.5 mr-1" />Add Lead
              </Button>
            </>
          )}
        />

        <AdvancedFilterSheet
          open={filterOpen}
          onOpenChange={setFilterOpen}
          fields={filterFields}
          values={filters}
          onChange={setFilter}
          onClear={clearAll}
          dateHint="Quick Select, month and custom range filter by the day a lead was added."
        />
        <div className="glass-card rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-muted-foreground text-xs">
              <th className="text-left py-3 px-4">Name</th>
              <th className="text-left py-3 px-4">Phone</th>
              <th className="text-left py-3 px-4">Status</th>
              <th className="text-left py-3 px-4">Source</th>
              <th className="text-left py-3 px-4">Assigned To</th>
              <th className="text-left py-3 px-4">Created By</th>
              <th className="text-left py-3 px-4">Actions</th>
            </tr></thead>
            <tbody>
              {loadingLeads ? (
                <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">Loading...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">No leads found</td></tr>
              ) : filtered.map(l => {
                return (
                <tr key={l.id} className="border-b hover:bg-muted/30 transition-colors">
                  <td className="py-3 px-4 font-medium">{l.name}</td>
                  <td className="py-3 px-4 text-muted-foreground">{l.phone}</td>
                  <td className="py-3 px-4"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[l.status] || 'bg-gray-100 text-gray-700'}`}>{l.status.replace('_', ' ')}</span></td>
                  <td className="py-3 px-4 text-muted-foreground">{l.source ? prettySource(l.source) : '—'}</td>
                  <td className="py-3 px-4 text-muted-foreground">{l.assigned_to_name || '—'}</td>
                  <td className="py-3 px-4 text-muted-foreground">{l.created_by_name || '—'}</td>
                  <td className="py-3 px-4">
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => { setEditing(l); setIsModalOpen(true); }}><Edit className="w-3.5 h-3.5" /></Button>
                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-500" onClick={() => handleDelete(l.id)}><Trash2 className="w-3.5 h-3.5" /></Button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={page}
          totalPages={Math.max(1, Math.ceil(totalCount / PAGE_SIZE))}
          totalCount={totalCount}
          onPageChange={setPage}
          loading={loadingLeads}
          pageSize={PAGE_SIZE}
          itemName="leads"
        />
      </div>

      {isModalOpen && (
        <CapitalLeadModal
          lead={editing}
          employees={employees}
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          onClose={() => { setIsModalOpen(false); setEditing(null); }}
          onSave={async (data) => {
            if (editing) await updateLead(editing.id, data);
            else await addLead(data);
            setIsModalOpen(false); setEditing(null);
          }}
        />
      )}

    </div>
  );
}
