import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContextDjango';
import { apiClient } from '@/lib/api';
import { capitalCustomerService, capitalTaskService, capitalServiceService, capitalLoanService, CapitalCustomer, CapitalTask, CapitalService, CapitalLoan } from '@/services/capital.service';import { toast } from 'sonner';
import { logger } from '@/lib/logger';

interface Employee { id: string; name: string; role: string; }

/** Search + filters for a list, keyed by API param name. */
type ListQuery = Record<string, string | number | boolean | undefined | null>;

const PAGE_SIZE = 100;

/** Drop empty values so they are not sent as filters. */
const cleanQuery = (q: ListQuery) =>
  Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined && v !== null));

interface CapitalContextType {
  customers: CapitalCustomer[];
  tasks: CapitalTask[];
  loans: CapitalLoan[];
  services: CapitalService[];
  employees: Employee[];
  currentUserId: string;
  currentUserRole: string;
  loadingCustomers: boolean;
  loadingTasks: boolean;
  loadingLoans: boolean;
  loadingServices: boolean;
  // Pagination
  servicesPage: number;
  servicesTotalPages: number;
  servicesTotalCount: number;
  loansPage: number;
  loansTotalPages: number;
  loansTotalCount: number;
  customersPage: number;
  customersTotalPages: number;
  customersTotalCount: number;
  loadServicesPage: (page: number) => Promise<void>;
  loadLoansPage: (page: number) => Promise<void>;
  loadCustomersPage: (page: number) => Promise<void>;
  filterServices: (filters: ListQuery) => Promise<void>;
  searchServices: (searchTerm: string) => Promise<void>;
  filterLoans: (filters: ListQuery) => Promise<void>;
  searchLoans: (searchTerm: string) => Promise<void>;
  filterCustomers: (filters: ListQuery) => Promise<void>;
  searchCustomers: (searchTerm: string) => Promise<void>;
  // customers
  addCustomer: (data: Partial<CapitalCustomer>) => Promise<void>;
  updateCustomer: (id: string, data: Partial<CapitalCustomer>) => Promise<void>;
  deleteCustomer: (id: string) => Promise<void>;
  bulkImportCustomers: (rows: any[]) => Promise<void>;
  convertToLead: (id: string) => Promise<void>;
  markCustomerConverted: (id: string) => void;
  refreshCustomers: () => Promise<void>;
  // tasks
  addTask: (data: Partial<CapitalTask>) => Promise<void>;
  updateTask: (id: string, data: Partial<CapitalTask>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  bulkImportTasks: (rows: any[]) => Promise<void>;
  refreshTasks: () => Promise<void>;
  // loans
  addLoan: (data: Partial<CapitalLoan>) => Promise<void>;
  updateLoan: (id: string, data: Partial<CapitalLoan>) => Promise<void>;
  deleteLoan: (id: string) => Promise<void>;
  bulkImportLoans: (rows: any[]) => Promise<void>;
  refreshLoans: () => Promise<void>;
  // services
  addService: (data: Partial<CapitalService>) => Promise<void>;
  updateService: (id: string, data: Partial<CapitalService>) => Promise<void>;
  deleteService: (id: string) => Promise<void>;
  bulkImportServices: (rows: any[]) => Promise<void>;
  refreshServices: () => Promise<void>;
}

const CapitalContext = createContext<CapitalContextType | undefined>(undefined);

export function useCapital() {
  const ctx = useContext(CapitalContext);
  if (!ctx) throw new Error('useCapital must be used within CapitalProvider');
  return ctx;
}

export function CapitalProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [customers, setCustomers] = useState<CapitalCustomer[]>([]);
  const [tasks, setTasks] = useState<CapitalTask[]>([]);
  const [loans, setLoans] = useState<CapitalLoan[]>([]);
  const [services, setServices] = useState<CapitalService[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [currentUserId, setCurrentUserId] = useState('');
  const [currentUserRole, setCurrentUserRole] = useState('');
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [loadingLoans, setLoadingLoans] = useState(false);
  const [loadingServices, setLoadingServices] = useState(false);
  
  // Pagination state
  const [servicesPage, setServicesPage] = useState(1);
  const [servicesTotalPages, setServicesTotalPages] = useState(1);
  const [servicesTotalCount, setServicesTotalCount] = useState(0);
  const [loansPage, setLoansPage] = useState(1);
  const [loansTotalPages, setLoansTotalPages] = useState(1);
  const [loansTotalCount, setLoansTotalCount] = useState(0);
  const [customersPage, setCustomersPage] = useState(1);
  const [customersTotalPages, setCustomersTotalPages] = useState(1);
  const [customersTotalCount, setCustomersTotalCount] = useState(0);
  

  const fetchEmployees = async () => {
    if (!user) return;
    try {
      const res = await (apiClient as any).request('/capital/company-info/') as any;
      const data = Array.isArray(res?.employees) ? res.employees : [];
      setCurrentUserId(res?.current_user_id?.toString() || user?.id || '');
      setCurrentUserRole(res?.current_user_role || user?.role || '');
      // If no capital-specific employees, fall back to all users
      if (data.length === 0) {
        const allUsers = await apiClient.getUsers() as any;
        const users = Array.isArray(allUsers) ? allUsers : allUsers?.results || [];
        setEmployees(users
          .filter((u: any) => ['employee', 'manager', 'admin'].includes(u.role))
          .map((u: any) => ({
            id: u.id.toString(),
            name: `${u.first_name} ${u.last_name}`.trim() || u.username,
            role: u.role,
          })));
      } else {
        setEmployees(data.map((u: any) => ({
          id: u.id.toString(),
          name: u.name,
          role: u.role,
        })));
      }
    } catch (e) {
      logger.error('Capital: fetchEmployees', e);
      // Fallback to all users on error
      try {
        const allUsers = await apiClient.getUsers() as any;
        const users = Array.isArray(allUsers) ? allUsers : allUsers?.results || [];
        setEmployees(users
          .filter((u: any) => ['employee', 'manager', 'admin'].includes(u.role))
          .map((u: any) => ({
            id: u.id.toString(),
            name: `${u.first_name} ${u.last_name}`.trim() || u.username,
            role: u.role,
          })));
      } catch { /* ignore */ }
    }
  };

  // ── Paged lists (calls, loans, services) ───────────────────────────────
  // Each list keeps one query: search plus every filter, keyed by API param name. Fetch, page,
  // filter and search all send that whole query, so any filter a page sets reaches the server.
  // The query lives in a ref, so it is never read stale, and only the latest request's
  // response is shown (an older, slower one is ignored).
  const runListQuery = async <T,>(opts: {
    label: string;
    list: (params: any) => Promise<any>;
    page: number;
    query: ListQuery;
    requestRef: React.MutableRefObject<number>;
    setItems: (rows: T[]) => void;
    setPage: (n: number) => void;
    setTotalCount: (n: number) => void;
    setTotalPages: (n: number) => void;
    setLoading: (v: boolean) => void;
    cacheKey?: string;
  }) => {
    if (!user) return;
    const requestId = ++opts.requestRef.current;
    opts.setLoading(true);
    try {
      const query = cleanQuery(opts.query);
      const res = await opts.list({ page: opts.page, page_size: PAGE_SIZE, ...query }) as any;
      if (requestId !== opts.requestRef.current) return;
      const rows: T[] = Array.isArray(res) ? res : res.results || [];
      const count = Array.isArray(res) ? rows.length : res.count ?? rows.length;
      opts.setItems(rows);
      opts.setPage(opts.page);
      opts.setTotalCount(count);
      opts.setTotalPages(Math.max(1, Math.ceil(count / PAGE_SIZE)));
      // Cache only the unfiltered first page (it is shown instantly on the next visit)
      if (opts.cacheKey && opts.page === 1 && Object.keys(query).length === 0) {
        localStorage.setItem(opts.cacheKey, JSON.stringify(rows));
      }
    } catch (e) {
      if (requestId === opts.requestRef.current) logger.error(`Capital: ${opts.label}`, e);
    } finally {
      if (requestId === opts.requestRef.current) opts.setLoading(false);
    }
  };

  // Calls
  const customersQuery = useRef<ListQuery>({});
  const customersRequest = useRef(0);
  const queryCustomers = (page: number) => runListQuery<CapitalCustomer>({
    label: 'customers', list: capitalCustomerService.list, page, query: customersQuery.current,
    requestRef: customersRequest, setItems: setCustomers, setPage: setCustomersPage,
    setTotalCount: setCustomersTotalCount, setTotalPages: setCustomersTotalPages,
    setLoading: setLoadingCustomers, cacheKey: 'capital_customers',
  });
  const fetchCustomers = () => queryCustomers(1);
  const loadCustomersPage = (page: number) => queryCustomers(page);
  /** Replace the filters (search is kept unless `filters` has its own `search`). */
  const filterCustomers = (filters: ListQuery) => {
    customersQuery.current = { search: customersQuery.current.search, ...filters };
    return queryCustomers(1);
  };
  const searchCustomers = (searchTerm: string) => {
    customersQuery.current = { ...customersQuery.current, search: searchTerm };
    return queryCustomers(1);
  };
  const fetchTasks = async () => {
    if (!user) return;
    setLoadingTasks(true);
    try {
      const res = await capitalTaskService.list({ page: 1, page_size: 100 }) as any;
      const data = Array.isArray(res) ? res : res.results || [];
      setTasks(data);
      // Cache for instant loading next time
      localStorage.setItem('capital_tasks', JSON.stringify(data));
    } catch (e) { logger.error('Capital: fetchTasks', e); }
    finally { setLoadingTasks(false); }
  };

  // Services
  const servicesQuery = useRef<ListQuery>({});
  const servicesRequest = useRef(0);
  const queryServices = (page: number) => runListQuery<CapitalService>({
    label: 'services', list: capitalServiceService.list, page, query: servicesQuery.current,
    requestRef: servicesRequest, setItems: setServices, setPage: setServicesPage,
    setTotalCount: setServicesTotalCount, setTotalPages: setServicesTotalPages,
    setLoading: setLoadingServices, cacheKey: 'capital_services',
  });
  const fetchServices = () => queryServices(1);
  const loadServicesPage = (page: number) => queryServices(page);
  const filterServices = (filters: ListQuery) => {
    servicesQuery.current = { search: servicesQuery.current.search, ...filters };
    return queryServices(1);
  };
  const searchServices = (searchTerm: string) => {
    servicesQuery.current = { ...servicesQuery.current, search: searchTerm };
    return queryServices(1);
  };

  // Loans
  const loansQuery = useRef<ListQuery>({});
  const loansRequest = useRef(0);
  const queryLoans = (page: number) => runListQuery<CapitalLoan>({
    label: 'loans', list: capitalLoanService.list, page, query: loansQuery.current,
    requestRef: loansRequest, setItems: setLoans, setPage: setLoansPage,
    setTotalCount: setLoansTotalCount, setTotalPages: setLoansTotalPages,
    setLoading: setLoadingLoans, cacheKey: 'capital_loans',
  });
  const fetchLoans = () => queryLoans(1);
  const loadLoansPage = (page: number) => queryLoans(page);
  const filterLoans = (filters: ListQuery) => {
    loansQuery.current = { search: loansQuery.current.search, ...filters };
    return queryLoans(1);
  };
  const searchLoans = (searchTerm: string) => {
    loansQuery.current = { ...loansQuery.current, search: searchTerm };
    return queryLoans(1);
  };
  // Load cached data immediately on mount
  useEffect(() => {
    if (user) {
      // Load from cache first for instant display
      const cachedServices = localStorage.getItem('capital_services');
      const cachedLoans = localStorage.getItem('capital_loans');
      const cachedCustomers = localStorage.getItem('capital_customers');
      const cachedTasks = localStorage.getItem('capital_tasks');
      
      if (cachedServices) {
        try {
          setServices(JSON.parse(cachedServices));
        } catch (e) { /* ignore */ }
      }
      if (cachedLoans) {
        try {
          setLoans(JSON.parse(cachedLoans));
        } catch (e) { /* ignore */ }
      }
      if (cachedCustomers) {
        try {
          setCustomers(JSON.parse(cachedCustomers));
        } catch (e) { /* ignore */ }
      }
      if (cachedTasks) {
        try {
          setTasks(JSON.parse(cachedTasks));
        } catch (e) { /* ignore */ }
      }
      
      // Then fetch fresh data in parallel (in background)
      Promise.all([
        fetchEmployees(),
        fetchCustomers(),
        fetchTasks(),
        fetchLoans(),
        fetchServices()
      ]);
    }
  }, [user?.id]);

  // ── Customers ──────────────────────────────────────────────────────────
  const addCustomer = async (data: Partial<CapitalCustomer>) => {
    try {
      const res = await capitalCustomerService.create(data) as CapitalCustomer;
      setCustomers(p => [res, ...p]);
      toast.success('Customer added');
    } catch { toast.error('Failed to add customer'); }
  };

  const updateCustomer = async (id: string, data: Partial<CapitalCustomer>) => {
    try {
      const res = await capitalCustomerService.update(id, data) as CapitalCustomer;
      setCustomers(p => p.map(c => c.id === id ? res : c));
      toast.success('Customer updated');
    } catch { toast.error('Failed to update customer'); }
  };

  const deleteCustomer = async (id: string) => {
    try {
      await capitalCustomerService.delete(id);
      setCustomers(p => p.filter(c => c.id !== id));
      toast.success('Customer deleted');
    } catch { toast.error('Failed to delete customer'); }
  };

  const bulkImportCustomers = async (rows: any[]) => {
    try {
      const res = await capitalCustomerService.bulkImport(rows) as any;
      toast.success(`Imported ${res.imported} customers`);
      await fetchCustomers();
    } catch { toast.error('Failed to import customers'); }
  };

  const convertToLead = async (id: string) => {
    try {
      await capitalCustomerService.convertToLead(id);
      setCustomers(p => p.map(c => c.id === id ? { ...c, is_converted: true } : c));
      toast.success('Converted to lead');
    } catch (e: any) {
      const msg = e?.message || '';
      if (msg.includes('Already converted')) toast.error('Already converted to a lead');
      else toast.error('Failed to convert to lead');
    }
  };

  const markCustomerConverted = (id: string) => {
    setCustomers(p => p.map(c => c.id === id ? { ...c, is_converted: true } : c));
  };

  // ── Tasks ──────────────────────────────────────────────────────────────
  const addTask = async (data: Partial<CapitalTask>) => {
    try {
      const res = await capitalTaskService.create(data) as CapitalTask;
      setTasks(p => [res, ...p]);
      toast.success('Task added');
    } catch { toast.error('Failed to add task'); }
  };

  const updateTask = async (id: string, data: Partial<CapitalTask>) => {
    try {
      const res = await capitalTaskService.update(id, data) as CapitalTask;
      setTasks(p => p.map(t => t.id === id ? res : t));
      toast.success('Task updated');
    } catch { toast.error('Failed to update task'); }
  };

  const deleteTask = async (id: string) => {
    try {
      await capitalTaskService.delete(id);
      setTasks(p => p.filter(t => t.id !== id));
      toast.success('Task deleted');
    } catch { toast.error('Failed to delete task'); }
  };

  const bulkImportTasks = async (rows: any[]) => {
    try {
      const res = await capitalTaskService.bulkImport(rows) as any;
      toast.success(`Imported ${res.imported} tasks`);
      await fetchTasks();
    } catch { toast.error('Failed to import tasks'); }
  };

  // ── Loans ──────────────────────────────────────────────────────────────
  const addLoan = async (data: Partial<CapitalLoan>) => {
    try {
      const res = await capitalLoanService.create(data) as CapitalLoan;
      setLoans(p => [res, ...p]);
      toast.success('Loan added');
    } catch (e: any) {
      // Parse error message to show specific details
      const errorMsg = e?.message || '';
      console.error('Add loan error:', errorMsg, e);
      
      try {
        // Try to parse the error details from the message
        const detailsMatch = errorMsg.match(/details: ({.*})/);
        if (detailsMatch) {
          const errorData = JSON.parse(detailsMatch[1]);
          
          // Check for validation errors (from serializer)
          if (errorData.phone) {
            toast.error(`Phone: ${errorData.phone}`);
            return;
          }
          
          if (errorData.loan_type) {
            toast.error(`Loan Type: ${errorData.loan_type}`);
            return;
          }
          
          if (errorData.applicant_name) {
            toast.error(`Name: ${errorData.applicant_name}`);
            return;
          }
          
          // Check for generic error message
          if (errorData.error) {
            toast.error(errorData.error);
            return;
          }
          
          // Check for any other field errors
          const firstErrorKey = Object.keys(errorData)[0];
          if (firstErrorKey) {
            const firstError = errorData[firstErrorKey];
            const errorText = Array.isArray(firstError) ? firstError[0] : firstError;
            toast.error(`${firstErrorKey}: ${errorText}`);
            return;
          }
        }
      } catch (parseError) {
        console.error('Error parsing loan error:', parseError);
        // If parsing fails, check for common error patterns
        if (errorMsg.includes('already exists') || errorMsg.includes('duplicate')) {
          toast.error('A loan of this type already exists for this phone number');
          return;
        }
        if (errorMsg.includes('required')) {
          toast.error('Please fill in all required fields');
          return;
        }
      }
      
      // Fallback to generic error
      toast.error('Failed to add loan. Please check all fields and try again.');
    }
  };

  const updateLoan = async (id: string, data: Partial<CapitalLoan>) => {
    try {
      const res = await capitalLoanService.update(id, data) as CapitalLoan;
      setLoans(p => p.map(l => l.id === id ? res : l));
      toast.success('Loan updated');
    } catch (e: any) {
      // Parse error message to show specific details
      const errorMsg = e?.message || '';
      
      try {
        // Try to parse the error details from the message
        const detailsMatch = errorMsg.match(/details: ({.*})/);
        if (detailsMatch) {
          const errorData = JSON.parse(detailsMatch[1]);
          
          // Check for validation errors (from serializer)
          if (errorData.phone) {
            toast.error(errorData.phone);
            return;
          }
          
          // Check for any field-specific errors
          const firstError = Object.values(errorData)[0];
          if (firstError) {
            toast.error(String(firstError));
            return;
          }
        }
      } catch (parseError) {
        // If parsing fails, show the raw error
        console.error('Update loan error:', errorMsg);
      }
      
      // Fallback to generic error
      toast.error('Failed to update loan');
    }
  };

  const deleteLoan = async (id: string) => {
    try {
      await capitalLoanService.delete(id);
      setLoans(p => p.filter(l => l.id !== id));
      toast.success('Loan deleted');
    } catch { toast.error('Failed to delete loan'); }
  };

  const bulkImportLoans = async (rows: any[]) => {
    try {
      const res = await capitalLoanService.bulkImport(rows) as any;
      toast.success(`Imported ${res.imported} loans`);
      await fetchLoans();
    } catch { toast.error('Failed to import loans'); }
  };

  // ── Services ──────────────────────────────────────────────────────────
  const addService = async (data: Partial<CapitalService>) => {
    try {
      const res = await capitalServiceService.create(data) as CapitalService;
      setServices(p => [res, ...p]);
      toast.success('Service added');
    } catch (e: any) {
      // Parse error message to show specific details
      const errorMsg = e?.message || '';
      console.error('Add service error:', errorMsg, e);
      
      try {
        // Try to parse the error details from the message
        const detailsMatch = errorMsg.match(/details: ({.*})/);
        if (detailsMatch) {
          const errorData = JSON.parse(detailsMatch[1]);
          
          // Check for validation errors (from serializer)
          if (errorData.phone) {
            toast.error(`Phone: ${errorData.phone}`);
            return;
          }
          
          if (errorData.service_type) {
            toast.error(`Service Type: ${errorData.service_type}`);
            return;
          }
          
          if (errorData.client_name) {
            toast.error(`Name: ${errorData.client_name}`);
            return;
          }
          
          if (errorData.financial_year) {
            toast.error(`Financial Year: ${errorData.financial_year}`);
            return;
          }
          
          // Check for generic error message
          if (errorData.error) {
            toast.error(errorData.error);
            return;
          }
          
          // Check for any other field errors
          const firstErrorKey = Object.keys(errorData)[0];
          if (firstErrorKey) {
            const firstError = errorData[firstErrorKey];
            const errorText = Array.isArray(firstError) ? firstError[0] : firstError;
            toast.error(`${firstErrorKey.replace(/_/g, ' ')}: ${errorText}`);
            return;
          }
        }
      } catch (parseError) {
        console.error('Error parsing service error:', parseError);
        // If parsing fails, check for common error patterns
        if (errorMsg.includes('already exists') || errorMsg.includes('duplicate')) {
          toast.error('A service record already exists for this phone number, service type, and financial year');
          return;
        }
        if (errorMsg.includes('required')) {
          toast.error('Please fill in all required fields');
          return;
        }
      }
      
      // Fallback to generic error
      toast.error('Failed to add service. Please check all fields and try again.');
    }
  };

  const updateService = async (id: string, data: Partial<CapitalService>) => {
    try {
      const res = await capitalServiceService.update(id, data) as CapitalService;
      setServices(p => p.map(s => s.id === id ? res : s));
      toast.success('Service updated');
    } catch (e: any) {
      // Parse error message to show specific details
      const errorMsg = e?.message || '';
      console.error('Update service error:', errorMsg, e);
      
      try {
        // Try to parse the error details from the message
        const detailsMatch = errorMsg.match(/details: ({.*})/);
        if (detailsMatch) {
          const errorData = JSON.parse(detailsMatch[1]);
          
          // Check for validation errors (from serializer)
          if (errorData.phone) {
            toast.error(errorData.phone);
            return;
          }
          
          // Check for any field-specific errors
          const firstErrorKey = Object.keys(errorData)[0];
          if (firstErrorKey) {
            const firstError = errorData[firstErrorKey];
            const errorText = Array.isArray(firstError) ? firstError[0] : firstError;
            toast.error(`${firstErrorKey.replace(/_/g, ' ')}: ${errorText}`);
            return;
          }
        }
      } catch (parseError) {
        console.error('Error parsing service update error:', parseError);
      }
      
      // Fallback to generic error
      toast.error('Failed to update service');
    }
  };

  const deleteService = async (id: string) => {
    try {
      await capitalServiceService.delete(id);
      setServices(p => p.filter(s => s.id !== id));
      toast.success('Service deleted');
    } catch { toast.error('Failed to delete service'); }
  };

  const bulkImportServices = async (rows: any[]) => {
    try {
      const res = await capitalServiceService.bulkImport(rows) as any;
      toast.success(`Imported ${res.imported} services`);
      await fetchServices();
    } catch { toast.error('Failed to import services'); }
  };

  return (
    <CapitalContext.Provider value={{
      customers, tasks, loans, services, employees,
      currentUserId, currentUserRole,
      loadingCustomers, loadingTasks, loadingLoans, loadingServices,
      servicesPage, servicesTotalPages, servicesTotalCount,
      loansPage, loansTotalPages, loansTotalCount,
      customersPage, customersTotalPages, customersTotalCount,
      loadServicesPage, loadLoansPage, loadCustomersPage,
      filterServices, searchServices,
      filterLoans, searchLoans,
      filterCustomers, searchCustomers,
      addCustomer, updateCustomer, deleteCustomer, bulkImportCustomers, convertToLead, markCustomerConverted, refreshCustomers: fetchCustomers,
      addTask, updateTask, deleteTask, bulkImportTasks, refreshTasks: fetchTasks,
      addLoan, updateLoan, deleteLoan, bulkImportLoans, refreshLoans: fetchLoans,
      addService, updateService, deleteService, bulkImportServices, refreshServices: fetchServices,
    }}>
      {children}
    </CapitalContext.Provider>
  );
}
