import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import TopBar from '@/components/layout/TopBar';
import { useCapital } from '@/contexts/CapitalCustomerContext';
import { Button } from '@/components/ui/button';
import { Plus, Trash2, Edit, RefreshCw, Upload, Download } from 'lucide-react';
import { CapitalTask, capitalTaskService } from '@/services/capital.service';
import { getApiError } from '@/services/agent-data.service';
import { Pagination } from '@/components/common/Pagination';
import {
  AdvancedFilterSheet, FilterToolbar, activeParams, buildChips, useFilterValues, type FilterField,
} from '@/components/common/AdvancedFilters';
import CapitalTaskModal from '@/components/capital/CapitalTaskModal';
import { format } from 'date-fns';
import * as XLSX from 'xlsx';

const STATUS_COLORS: Record<string, string> = {
  in_progress: 'bg-blue-100 text-blue-700',
  follow_up: 'bg-yellow-100 text-yellow-700',
  document_collection: 'bg-orange-100 text-orange-700',
  processing: 'bg-purple-100 text-purple-700',
  completed: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-700',
};
const PRIORITY_COLORS: Record<string, string> = {
  low: 'bg-gray-100 text-gray-600', medium: 'bg-yellow-100 text-yellow-700',
  high: 'bg-orange-100 text-orange-700', urgent: 'bg-red-100 text-red-700',
};

const PAGE_SIZE = 50;

const TASK_STATUS_OPTIONS = [
  { value: 'in_progress', label: 'In Progress' }, { value: 'follow_up', label: 'Follow Up' },
  { value: 'document_collection', label: 'Document Collection' }, { value: 'processing', label: 'Processing' },
  { value: 'completed', label: 'Completed' }, { value: 'rejected', label: 'Rejected' },
];
const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }, { value: 'urgent', label: 'Urgent' },
];
const LINKED_OPTIONS = [
  { value: 'loan', label: 'Linked to Loan' }, { value: 'service', label: 'Linked to Service' }, { value: 'none', label: 'Not linked' },
];
const DUE_OPTIONS = [
  { value: 'overdue', label: 'Overdue (still open)' }, { value: 'today', label: 'Due Today' },
  { value: 'upcoming', label: 'Upcoming' }, { value: 'none', label: 'No due date' },
];

// Filter values, keyed by API param name ('' = not filtered)
const TASK_FILTERS = {
  status: '', priority: '', linked: '', due: '', assigned_to: '', created_by: '', date_from: '', date_to: '',
};

export default function AdminCapitalTasks() {
  // addTask / updateTask / deleteTask / bulkImportTasks still go through the shared context (it keeps
  // the task list other screens use); this page loads its own filtered, paginated list from the server.
  const { loans, services, employees, currentUserId, currentUserRole,
    addTask, updateTask, deleteTask, bulkImportTasks } = useCapital();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const { values: filters, set: setFilter, clear: clearFilters } = useFilterValues(TASK_FILTERS);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<CapitalTask | null>(null);

  const [tasks, setTasks] = useState<CapitalTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  // Search + every filter, as sent to the server. Any change goes back to page 1.
  const query = useMemo<Record<string, string>>(() => ({ ...activeParams(filters), search: debouncedSearch }), [filters, debouncedSearch]);
  useEffect(() => { setPage(1); }, [query]);

  const loadTasks = useCallback(async () => {
    setLoadingTasks(true);
    try {
      const res = await capitalTaskService.list({ page, page_size: PAGE_SIZE, ...activeParams(query) }) as any;
      const rows: CapitalTask[] = Array.isArray(res) ? res : res?.results || [];
      setTasks(rows);
      setTotalCount(Array.isArray(res) ? rows.length : res?.count ?? rows.length);
    } catch (err) {
      toast.error(getApiError(err, 'Could not load tasks.'));
    } finally {
      setLoadingTasks(false);
    }
  }, [page, query]);

  useEffect(() => { loadTasks(); }, [loadTasks]);

  const filtered = tasks; // search and filters are applied by the server

  const isEmployee = currentUserRole === 'employee';
  const peopleOptions = employees.map((e) => ({ value: String(e.id), label: e.name }));
  const filterFields: FilterField[] = [
    { key: 'status', label: 'Status', allLabel: 'All Status', options: TASK_STATUS_OPTIONS },
    { key: 'priority', label: 'Priority', allLabel: 'All Priorities', options: PRIORITY_OPTIONS },
    { key: 'linked', label: 'Linked To', allLabel: 'All Links', options: LINKED_OPTIONS },
    { key: 'due', label: 'Due Date', allLabel: 'Any Due Date', options: DUE_OPTIONS },
    // Employees only see their own tasks, so these two would offer nothing
    { key: 'assigned_to', label: 'Assigned To', allLabel: 'All Assignees', options: peopleOptions, hidden: isEmployee },
    { key: 'created_by', label: 'Added By', allLabel: 'Anyone', options: peopleOptions, hidden: isEmployee },
  ];
  const chips = buildChips(filterFields, filters, setFilter, 'Added');
  const clearAll = () => { clearFilters(); setSearch(''); };

  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggleSelect = (id: string) =>
    setSelected(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () =>
    setSelected(selected.size === filtered.length ? new Set() : new Set(filtered.map(t => t.id)));
  const handleBulkDelete = async () => {
    if (!confirm(`Delete ${selected.size} task(s)?`)) return;
    await Promise.all([...selected].map(id => deleteTask(id)));
    setSelected(new Set());
    loadTasks();
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this task?')) return;
    await deleteTask(id);
    loadTasks();
  };

  const handleExport = async () => {
    let rows: CapitalTask[];
    try {
      // Every task matching the current search + filters, not only this page
      const res = await capitalTaskService.list({ ...activeParams(query), page_size: 10000 }) as any;
      rows = Array.isArray(res) ? res : res?.results || [];
    } catch (err) {
      toast.error(getApiError(err, 'Could not export tasks.'));
      return;
    }
    const data = rows.map(t => ({
      Title: t.title, Description: t.description || '',
      Status: t.status.replace(/_/g, ' '), Priority: t.priority,
      'Linked Loan': t.loan_name || '', 'Loan Phone': t.loan_phone || '',
      'Linked Service': t.service_name || '', 'Service Type': t.service_type_display || '',
      'Assigned To': t.assigned_to_name || '',
      'Due Date': t.due_date ? format(new Date(t.due_date), 'yyyy-MM-dd HH:mm') : '',
      'Created At': format(new Date(t.created_at), 'yyyy-MM-dd'),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tasks');
    XLSX.writeFile(wb, `capital-tasks-${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast.success(`Exported ${data.length} tasks`);
  };

  const downloadTemplate = () => {
    const ws = XLSX.utils.json_to_sheet([{
      Title: 'Follow up with client', Description: 'Call and confirm documents',
      Status: 'in progress', Priority: 'medium',
      'Due Date': '2025-06-01 10:00',
    }]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tasks');
    XLSX.writeFile(wb, 'tasks-template.xlsx');
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const wb = XLSX.read(new Uint8Array(ev.target?.result as ArrayBuffer), { type: 'array' });
      const rows: any[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      await bulkImportTasks(rows.map(r => ({
        title: r['Title'] || '',
        description: r['Description'] || '',
        status: r['Status']?.toLowerCase().replace(/ /g, '_') || 'in_progress',
        priority: r['Priority']?.toLowerCase() || 'medium',
        due_date: r['Due Date'] || undefined,
      })));
      loadTasks();
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  return (
    <div className="min-h-screen">
      <TopBar title="Eswari Capital — Tasks" subtitle="Follow-up tasks for loans and services" />
      <div className="p-4 md:p-6 space-y-4">
        <FilterToolbar
          search={search}
          onSearch={setSearch}
          placeholder="Search title, description, loan or client name..."
          chips={chips}
          onOpenFilters={() => setFilterOpen(true)}
          onClearAll={clearAll}
          actions={(
            <>
              <label className="cursor-pointer">
                <input type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImport} />
                <span className="inline-flex items-center justify-center gap-1 px-3 h-9 border rounded-full text-sm hover:bg-muted cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Import</span>
                </span>
              </label>
              <Button variant="outline" size="sm" className="rounded-full h-9" onClick={downloadTemplate}>
                <Download className="w-3.5 h-3.5 sm:mr-1" />
                <span className="hidden sm:inline">Template</span>
              </Button>
              <Button variant="outline" size="sm" className="rounded-full h-9" onClick={handleExport}>
                <Download className="w-3.5 h-3.5 sm:mr-1" />
                <span className="hidden sm:inline">Export ({totalCount})</span>
              </Button>
              <Button variant="outline" size="sm" className="rounded-full h-9" onClick={loadTasks} aria-label="Refresh">
                <RefreshCw className="w-3.5 h-3.5" />
              </Button>
              <Button size="sm" className="rounded-full h-9" onClick={() => { setEditing(null); setIsModalOpen(true); }}>
                <Plus className="w-3.5 h-3.5 mr-1" />Add Task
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
          dateHint="Quick Select, month and custom range filter by the day a task was added. Use Due Date for deadlines."
        />
        {selected.size > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">{selected.size} selected</span>
            <Button size="sm" variant="destructive" className="rounded-full h-7 text-xs" onClick={handleBulkDelete}>
              <Trash2 className="w-3.5 h-3.5 mr-1" />Delete
            </Button>
            <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        )}

        {/* Desktop Table View */}
        <div className="hidden md:block glass-card rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-muted-foreground text-xs">
              <th className="py-3 px-4 w-8"><input type="checkbox" className="rounded" checked={filtered.length > 0 && selected.size === filtered.length} onChange={toggleAll} /></th>
              <th className="text-left py-3 px-4">Title</th>
              <th className="text-left py-3 px-4">Linked To</th>
              <th className="text-left py-3 px-4">Status</th>
              <th className="text-left py-3 px-4">Priority</th>
              <th className="text-left py-3 px-4">Assigned To</th>
              <th className="text-left py-3 px-4">Due Date</th>
              <th className="text-left py-3 px-4">Actions</th>
            </tr></thead>
            <tbody>
              {loadingTasks ? (
                <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">Loading...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">No tasks found</td></tr>
              ) : filtered.map(t => (
                <tr key={t.id} className={`border-b hover:bg-muted/30 transition-colors ${selected.has(t.id) ? 'bg-primary/5' : ''}`}>
                  <td className="py-3 px-4"><input type="checkbox" className="rounded" checked={selected.has(t.id)} onChange={() => toggleSelect(t.id)} /></td>
                  <td className="py-3 px-4 font-medium">{t.title || '—'}</td>
                  <td className="py-3 px-4 text-muted-foreground text-xs">
                    {t.loan_name && <div><span className="font-medium text-blue-600">Loan:</span> {t.loan_name} · {t.loan_phone}</div>}
                    {t.service_name && <div><span className="font-medium text-orange-600">Service:</span> {t.service_name} · {t.service_type_display}</div>}
                    {!t.loan_name && !t.service_name && '—'}
                  </td>
                  <td className="py-3 px-4"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[t.status] || 'bg-gray-100 text-gray-700'}`}>{t.status.replace(/_/g, ' ')}</span></td>
                  <td className="py-3 px-4"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${PRIORITY_COLORS[t.priority] || ''}`}>{t.priority}</span></td>
                  <td className="py-3 px-4 text-muted-foreground">{t.assigned_to_name || '—'}</td>
                  <td className="py-3 px-4 text-muted-foreground">{t.due_date ? format(new Date(t.due_date), 'MMM dd, yyyy') : '—'}</td>
                  <td className="py-3 px-4">
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => { setEditing(t); setIsModalOpen(true); }}><Edit className="w-3.5 h-3.5" /></Button>
                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-500" onClick={() => handleDelete(t.id)}><Trash2 className="w-3.5 h-3.5" /></Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Card View */}
        <div className="md:hidden space-y-3">
          {loadingTasks ? (
            <div className="text-center py-8 text-muted-foreground">Loading...</div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">No tasks found</div>
          ) : filtered.map(t => (
            <div key={t.id} className={`glass-card rounded-xl p-4 ${selected.has(t.id) ? 'ring-2 ring-primary' : ''}`}>
              <div className="flex items-start gap-3 mb-3">
                <input type="checkbox" className="rounded mt-1" checked={selected.has(t.id)} onChange={() => toggleSelect(t.id)} />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-base mb-2">{t.title || 'Untitled Task'}</div>
                  {t.description && <div className="text-sm text-muted-foreground mb-2">{t.description}</div>}
                </div>
              </div>

              {(t.loan_name || t.service_name) && (
                <div className="mb-3 p-2 bg-muted/30 rounded-lg">
                  {t.loan_name && (
                    <div className="text-sm">
                      <span className="font-medium text-blue-600">Loan:</span> {t.loan_name}
                      {t.loan_phone && <div className="text-xs text-muted-foreground">{t.loan_phone}</div>}
                    </div>
                  )}
                  {t.service_name && (
                    <div className="text-sm">
                      <span className="font-medium text-orange-600">Service:</span> {t.service_name}
                      {t.service_type_display && <div className="text-xs text-muted-foreground">{t.service_type_display}</div>}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-2 mb-3">
                <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${STATUS_COLORS[t.status] || 'bg-gray-100 text-gray-700'}`}>
                  {t.status.replace(/_/g, ' ')}
                </span>
                <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${PRIORITY_COLORS[t.priority] || ''}`}>
                  {t.priority}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 mb-3 text-sm">
                {t.assigned_to_name && (
                  <div>
                    <div className="text-xs text-muted-foreground">Assigned To</div>
                    <div className="font-medium">{t.assigned_to_name}</div>
                  </div>
                )}
                {t.due_date && (
                  <div>
                    <div className="text-xs text-muted-foreground">Due Date</div>
                    <div className="font-medium">{format(new Date(t.due_date), 'MMM dd, yyyy')}</div>
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-3 border-t border-border">
                <Button variant="outline" size="sm" className="flex-1 h-8 text-xs rounded-full" onClick={() => { setEditing(t); setIsModalOpen(true); }}>
                  <Edit className="w-3.5 h-3.5 mr-1" />Edit
                </Button>
                <Button variant="outline" size="sm" className="h-8 w-8 p-0 rounded-full text-red-500" onClick={() => handleDelete(t.id)}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        <Pagination
          currentPage={page}
          totalPages={Math.max(1, Math.ceil(totalCount / PAGE_SIZE))}
          totalCount={totalCount}
          onPageChange={setPage}
          loading={loadingTasks}
          pageSize={PAGE_SIZE}
          itemName="tasks"
        />
      </div>

      {isModalOpen && (
        <CapitalTaskModal
          task={editing}
          loans={loans}
          services={services}
          employees={employees}
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          onClose={() => { setIsModalOpen(false); setEditing(null); }}
          onSave={async (data) => {
            if (editing) await updateTask(editing.id, data);
            else await addTask(data);
            setIsModalOpen(false); setEditing(null);
            loadTasks();
          }}
        />
      )}
    </div>
  );
}
