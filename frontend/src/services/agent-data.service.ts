import { apiClient, API_BASE_URL } from '@/lib/api';

export type AgentEntryStatus = 'new' | 'assigned' | 'rejected';

export interface AgentService {
  value: string;
  label: string;
}

export interface AgentCompany {
  id: number;
  name: string;
  code: string;
  /** Services this company offers (the custom option is added by the form). */
  services: AgentService[];
}

/** Key used for the free-text "Custom / Other" service. */
export const CUSTOM_SERVICE = 'custom';

/** Where a record is now. waiting/rejected before assignment; lead -> task -> done/closed after. */
export type AgentStage = 'waiting' | 'rejected' | 'lead' | 'task' | 'done' | 'closed' | 'removed';

export interface AgentProgressStep {
  key: string;
  label: string;
  done: boolean;
  date: string | null;
  detail: string;
  /** done = finished, active = happening now, closed = ended without success, todo = not reached */
  state: 'done' | 'active' | 'closed' | 'todo';
}

export interface AgentProgress {
  stage: AgentStage;
  label: string;
  steps: AgentProgressStep[];
  lead: { status: string; status_label: string; updated_at: string | null } | null;
  task: { status: string; status_label: string; updated_at: string | null } | null;
  files: { kind: 'loan' | 'service'; name: string; status_label: string; updated_at: string | null }[];
}

export interface AgentEntry {
  progress: AgentProgress;
  id: number;
  name: string;
  phone: string;
  email: string;
  location: string;
  notes: string;
  status: AgentEntryStatus;
  reject_reason: string;
  company_id: number;
  company_name: string;
  company_code: string;
  created_by_id: number | null;
  created_by_name: string | null;
  assigned_to_id: number | null;
  assigned_to_name: string | null;
  assigned_by_name: string | null;
  assigned_at: string | null;
  lead_type: string;
  lead_id: number | null;
  services: string[];
  custom_service: string;
  /** Readable service names, with the custom text in place of "custom". */
  services_display: string[];
  created_at: string;
}

export interface AgentEntryList {
  results: AgentEntry[];
  count: number;
  page: number;
  total_pages: number;
  /** Per-stage counts follow the other active filters; new/assigned are the older status names. */
  counts: Record<AgentStage, number> & { all: number; new: number; assigned: number };
}

/** Stage filter tabs, in the order a record moves through them. */
export const STAGE_TABS: { value: AgentStage | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'waiting', label: 'Waiting' },
  { value: 'lead', label: 'Lead' },
  { value: 'task', label: 'Task' },
  { value: 'done', label: 'Completed' },
  { value: 'closed', label: 'Closed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'removed', label: 'Removed' },
];

/** Services to offer in the filter: the chosen company's, or every company's when none is chosen. */
export function serviceFilterOptions(companies: AgentCompany[], companyId: string): AgentService[] {
  const list = companyId === 'all' ? companies : companies.filter((c) => String(c.id) === companyId);
  const seen = new Map<string, string>();
  list.forEach((c) => c.services.forEach((s) => { if (!seen.has(s.value)) seen.set(s.value, s.label); }));
  if (!seen.has(CUSTOM_SERVICE)) seen.set(CUSTOM_SERVICE, 'Custom / Other');
  return Array.from(seen, ([value, label]) => ({ value, label }));
}

export interface AgentStats {
  total: number;
  new: number;
  assigned: number;
  rejected: number;
  today: number;
  /** Counts per stage (agents only; null for admins). */
  progress: Record<AgentStage, number> | null;
  by_company: {
    company_id: number;
    company_name: string;
    company_code: string;
    total: number;
    new: number;
    assigned: number;
    rejected: number;
  }[];
}

export interface AgentListParams {
  search?: string;
  status?: AgentEntryStatus | '';
  stage?: AgentStage | '';
  service?: string;
  company?: number | string;
  created_by?: number | string;
  assigned_to?: number | string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

export interface AgentEntryInput {
  name: string;
  phone: string;
  email?: string;
  location?: string;
  notes?: string;
  company: number;
  services?: string[];
  custom_service?: string;
}

export interface UploadResult {
  message: string;
  created: number;
  duplicates: number;
  invalid: number;
  errors: string[];
  total_rows: number;
}

export interface SkippedRecord {
  id: number;
  name: string;
  phone: string;
  reason: string;
}

export interface AssignResult {
  message: string;
  assigned: number;
  skipped: SkippedRecord[];
}

export interface AssignableEmployee {
  id: number;
  name: string;
  role: string;
  label: string;
}

/** Pull the backend's `error` text out of an apiClient error, or return the fallback. */
export function getApiError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const message = err instanceof Error ? err.message : String(err ?? '');
  const detailsIndex = message.indexOf('details: ');
  if (detailsIndex !== -1) {
    try {
      const details = JSON.parse(message.slice(detailsIndex + 'details: '.length));
      if (typeof details?.error === 'string') return details.error;
      if (typeof details?.detail === 'string') return details.detail;
    } catch {
      // fall through to the fallback
    }
  }
  return fallback;
}

/** Same as getApiError, but also returns the `skipped` list some endpoints include on errors. */
export function getApiErrorSkipped(err: unknown): SkippedRecord[] {
  const message = err instanceof Error ? err.message : '';
  const detailsIndex = message.indexOf('details: ');
  if (detailsIndex === -1) return [];
  try {
    const details = JSON.parse(message.slice(detailsIndex + 'details: '.length));
    return Array.isArray(details?.skipped) ? details.skipped : [];
  } catch {
    return [];
  }
}

function toQuery(params: Record<string, unknown>): string {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') {
      q.set(key, String(value));
    }
  });
  const s = q.toString();
  return s ? `?${s}` : '';
}

const BASE = '/agent-data';

export const AgentDataService = {
  getCompanies(): Promise<AgentCompany[]> {
    return apiClient.get(`${BASE}/companies/`);
  },

  list(params: AgentListParams = {}): Promise<AgentEntryList> {
    return apiClient.get(`${BASE}/entries/${toQuery({ ...params })}`);
  },

  create(data: AgentEntryInput): Promise<AgentEntry> {
    return apiClient.post(`${BASE}/entries/`, data);
  },

  update(id: number, data: Partial<Omit<AgentEntryInput, 'company'>>): Promise<AgentEntry> {
    return apiClient.patch(`${BASE}/entries/${id}/`, data);
  },

  remove(id: number): Promise<null> {
    return apiClient.delete(`${BASE}/entries/${id}/`);
  },

  stats(): Promise<AgentStats> {
    return apiClient.get(`${BASE}/stats/`);
  },

  upload(file: File, company: number): Promise<UploadResult> {
    const form = new FormData();
    form.append('file', file);
    form.append('company', String(company));
    return apiClient.post(`${BASE}/bulk-upload/`, form);
  },

  /** Download the Excel template (public endpoint, so a plain fetch is enough). */
  async downloadTemplate(): Promise<void> {
    const response = await fetch(`${API_BASE_URL}${BASE}/template/`);
    if (!response.ok) throw new Error('Could not download the template');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'agent_data_template.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // ── admin only ──────────────────────────────────────────────
  getEmployees(company: number): Promise<AssignableEmployee[]> {
    return apiClient.get(`${BASE}/employees/?company=${company}`);
  },

  getAgents(): Promise<{ id: number; name: string }[]> {
    return apiClient.get(`${BASE}/agents/`);
  },

  assign(payload: {
    assigned_to: number;
    ids?: number[];
    select_all?: boolean;
    limit?: number;
    search?: string;
    service?: string;
    created_by?: number | string;
    date_from?: string;
    date_to?: string;
  }): Promise<AssignResult> {
    return apiClient.post(`${BASE}/assign/`, payload);
  },

  reject(ids: number[], reason: string): Promise<{ message: string; updated: number }> {
    return apiClient.post(`${BASE}/reject/`, { ids, reason });
  },

  bulkDelete(ids: number[]): Promise<{ message: string; deleted: number }> {
    return apiClient.post(`${BASE}/bulk-delete/`, { ids });
  },
};

/** Tell the admin sidebar to refresh its "new agent data" badge. */
export function notifyAgentDataChanged() {
  window.dispatchEvent(new Event('agentDataUpdated'));
}
