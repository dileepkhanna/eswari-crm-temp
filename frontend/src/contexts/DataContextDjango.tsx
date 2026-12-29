import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { Announcement, Lead, Project, Task, Leave } from '@/types';
import { useNotifications } from './NotificationContext';
import { useAuth } from '@/contexts/AuthContextDjango';
import { useCompany } from '@/contexts/CompanyContext';
import { apiClient } from '@/lib/api';
import { getMediaUrl } from '@/lib/api';
import { logLeadActivity, logTaskActivity, logProjectActivity, logLeaveActivity } from '@/lib/activityLogger';
import { toast } from 'sonner';

import { logger } from '@/lib/logger';

// Import WebSocket hook (will be available after WebSocketProvider is added)
let useWebSocketHook: any = null;
try {
  const wsModule = await import('./WebSocketContext');
  useWebSocketHook = wsModule.useWebSocket;
} catch (error) {
  logger.warn('WebSocket context not available yet');
}
interface DataContextType {
  leads: Lead[];
  leadsPage: number;
  leadsTotalPages: number;
  leadsTotalCount: number;
  leadsSearch: string;
  leadsStatus: string;
  leadsUser: string;
  setLeadsPage: (page: number) => void;
  setLeadsSearch: (s: string) => void;
  setLeadsStatus: (s: string) => void;
  setLeadsUser: (userId: string) => void;
  tasks: Task[];
  projects: Project[];
  announcements: Announcement[];
  leaves: Leave[];
  loading: boolean;
  refreshData: (showLoading?: boolean) => Promise<void>;
  addLeadToState: (lead: Lead) => void; // Add function to directly update leads state
  addLead: (lead: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateLead: (id: string, data: Partial<Lead>) => Promise<void>;
  deleteLead: (id: string) => Promise<void>;
  bulkDeleteLeads: (ids: string[]) => Promise<any>; // Add bulk delete function
  bulkDeleteLeadsByFilter: (filters: { search?: string; status?: string; source?: string }) => Promise<{ deleted_count: number }>;
  addTask: (task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateTask: (id: string, data: Partial<Task>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  addProject: (project: Omit<Project, 'id' | 'createdAt'>) => Promise<void>;
  updateProject: (id: string, data: Partial<Project>) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  addAnnouncement: (announcement: Omit<Announcement, 'id' | 'createdAt' | 'createdBy'>) => Promise<void>;
  updateAnnouncement: (id: string, data: Partial<Announcement>) => Promise<void>;
  deleteAnnouncement: (id: string) => Promise<void>;
  toggleAnnouncementActive: (id: string) => Promise<void>;
  addLeave: (leave: Omit<Leave, 'id' | 'createdAt'>) => Promise<void>;
  updateLeave: (id: string, data: Partial<Leave>) => Promise<void>;
  deleteLeave: (id: string) => Promise<void>;
  approveLeave: (id: string) => Promise<void>;
  rejectLeave: (id: string, reason?: string) => Promise<void>;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

// Helper to convert Django API response to Leave type
const apiToLeave = (apiLeave: any): Leave => ({
  id: apiLeave.id.toString(),
  userId: apiLeave.user.toString(),
  userName: apiLeave.user_name,
  userRole: apiLeave.user_role as 'admin' | 'manager' | 'employee',
  type: apiLeave.leave_type as 'sick' | 'casual' | 'annual' | 'other',
  startDate: new Date(apiLeave.start_date),
  endDate: new Date(apiLeave.end_date),
  reason: apiLeave.reason,
  status: apiLeave.status as 'pending' | 'approved' | 'rejected',
  approvedBy: apiLeave.approved_by?.toString(),
  createdAt: new Date(apiLeave.created_at),
});

// Helper to convert Django API response to Lead type
export const apiToLead = (apiLead: any): Lead => ({
  id: apiLead.id.toString(),
  name: apiLead.name,
  phone: apiLead.phone || '',
  email: apiLead.email || '',
  address: apiLead.address || '',
  requirementType: apiLead.requirement_type || 'apartment',
  bhkRequirement: apiLead.bhk_requirement || '2',
  budgetMin: Number(apiLead.budget_min) || 0,
  budgetMax: Number(apiLead.budget_max) || 0,
  description: apiLead.description || '',
  preferredLocation: apiLead.preferred_location || '',
  source: apiLead.source || 'website',
  status: apiLead.status,
  followUpDate: apiLead.follow_up_date ? new Date(apiLead.follow_up_date) : undefined,
  notes: [],
  createdBy: apiLead.created_by_detail?.id?.toString() || apiLead.created_by?.toString() || '',
  createdByName: apiLead.created_by_detail
    ? (`${apiLead.created_by_detail.first_name || ''} ${apiLead.created_by_detail.last_name || ''}`.trim() || apiLead.created_by_detail.username)
    : undefined,
  assignedTo: apiLead.assigned_to_detail?.id?.toString() || apiLead.assigned_to?.toString() || undefined,
  assignedToName: apiLead.assigned_to_detail
    ? (`${apiLead.assigned_to_detail.first_name || ''} ${apiLead.assigned_to_detail.last_name || ''}`.trim() || apiLead.assigned_to_detail.username)
    : undefined,
  assignedProjects: apiLead.assigned_projects || [], // New multiple projects field
  assignedProject: apiLead.assigned_project || '', // Keep for backward compatibility
  createdAt: new Date(apiLead.created_at),
  updatedAt: new Date(apiLead.updated_at),
  // Conversion tracking
  is_converted: apiLead.is_converted || false,
  converted_task_id: apiLead.converted_task_id,
  converted_at: apiLead.converted_at ? new Date(apiLead.converted_at) : undefined,
});

// Helper to convert Django API response to Project type
const apiToProject = (apiProject: any): Project => {
  // Helper function to safely parse dates
  const parseDate = (dateValue: any): Date => {
    if (!dateValue) return new Date(); // Default to current date if null/undefined
    const parsed = new Date(dateValue);
    return isNaN(parsed.getTime()) ? new Date() : parsed; // Return current date if invalid
  };

  return {
    id: apiProject.id.toString(),
    name: apiProject.name,
    location: apiProject.location || '',
    type: apiProject.type || 'apartment',
    priceMin: Number(apiProject.priceMin || apiProject.budget) || 0,
    priceMax: Number(apiProject.priceMax || apiProject.budget) || 0,
    launchDate: parseDate(apiProject.launchDate || apiProject.start_date),
    possessionDate: parseDate(apiProject.possessionDate || apiProject.end_date || apiProject.launchDate || apiProject.start_date),
    amenities: Array.isArray(apiProject.amenities) 
      ? apiProject.amenities 
      : typeof apiProject.amenities === 'string' 
        ? apiProject.amenities.split(',').map(a => a.trim()).filter(a => a.length > 0)
        : [],
    description: apiProject.description || '',
    towerDetails: apiProject.towerDetails || '',
    nearbyLandmarks: Array.isArray(apiProject.nearbyLandmarks) ? apiProject.nearbyLandmarks : [],
    availability: apiProject.availability || '',
    coverImage: getMediaUrl(apiProject.coverImage || apiProject.cover_image || ''),
    blueprintImage: getMediaUrl(apiProject.blueprintImage || apiProject.blueprint_image || ''),
    status: apiProject.status,
    createdAt: parseDate(apiProject.created_at),
  };
};

// Helper to convert Django API response to Task type
const apiToTask = (apiTask: any): Task => ({
  id: apiTask.id.toString(),
  leadId: apiTask.lead?.toString() || '',
  lead: apiTask.lead_detail ? {
    id: apiTask.lead_detail.id.toString(),
    name: apiTask.lead_detail.name,
    phone: apiTask.lead_detail.phone || '',
    email: apiTask.lead_detail.email || '',
    address: apiTask.lead_detail.address || '',
    requirementType: apiTask.lead_detail.requirement_type || 'apartment',
    bhkRequirement: apiTask.lead_detail.bhk_requirement || '2',
    budgetMin: Number(apiTask.lead_detail.budget_min) || 0,
    budgetMax: Number(apiTask.lead_detail.budget_max) || 0,
    description: apiTask.lead_detail.description || '',
    preferredLocation: apiTask.lead_detail.preferred_location || '',
    source: apiTask.lead_detail.source || 'website',
    status: apiTask.lead_detail.status,
    followUpDate: apiTask.lead_detail.follow_up_date ? new Date(apiTask.lead_detail.follow_up_date) : undefined,
    notes: [],
    createdBy: apiTask.lead_detail.created_by?.toString() || '',
    assignedProject: apiTask.lead_detail.assigned_project || '',
    createdAt: new Date(apiTask.lead_detail.created_at),
    updatedAt: new Date(apiTask.lead_detail.updated_at),
  } : {
    id: '',
    name: apiTask.title || 'Task',
    phone: '',
    email: '',
    address: '',
    requirementType: 'apartment',
    bhkRequirement: '2',
    budgetMin: 0,
    budgetMax: 0,
    description: apiTask.description || '',
    status: 'hot',
    notes: [],
    createdBy: '',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  status: apiTask.status,
  nextActionDate: apiTask.due_date ? new Date(apiTask.due_date) : undefined,
  // Map backend description to notes array
  notes: apiTask.description ? [{
    id: '1',
    content: apiTask.description,
    createdBy: apiTask.created_by?.toString() || 'system',
    createdAt: new Date(apiTask.updated_at || apiTask.created_at),
  }] : [],
  attachments: [],
  assignedTo: apiTask.assigned_to_detail?.id?.toString() || apiTask.assigned_to?.toString() || '',
  assignedToName: apiTask.assigned_to_detail
    ? (`${apiTask.assigned_to_detail.first_name || ''} ${apiTask.assigned_to_detail.last_name || ''}`.trim() || apiTask.assigned_to_detail.username)
    : undefined,
  assignedProject: apiTask.project_detail?.id?.toString() || apiTask.project?.toString() || '',
  createdAt: new Date(apiTask.created_at),
  updatedAt: new Date(apiTask.updated_at),
  createdBy: apiTask.created_by_detail?.id?.toString() || apiTask.created_by?.toString() || '',
  createdByName: apiTask.created_by_detail
    ? (`${apiTask.created_by_detail.first_name || ''} ${apiTask.created_by_detail.last_name || ''}`.trim() || apiTask.created_by_detail.username)
    : undefined,
  // Conversion tracking
  converted_from_lead_id: apiTask.converted_from_lead_id,
  converted_at: apiTask.converted_at ? new Date(apiTask.converted_at) : undefined,
  converted_by: apiTask.converted_by_detail?.id?.toString() || apiTask.converted_by?.toString() || undefined,
  converted_by_name: apiTask.converted_by_detail
    ? (`${apiTask.converted_by_detail.first_name || ''} ${apiTask.converted_by_detail.last_name || ''}`.trim() || apiTask.converted_by_detail.username)
    : undefined,
});

export function DataProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { selectedCompany } = useCompany();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadsPage, setLeadsPage] = useState(1);
  const [leadsTotalPages, setLeadsTotalPages] = useState(1);
  const [leadsTotalCount, setLeadsTotalCount] = useState(0);
  const [leadsSearch, setLeadsSearchRaw] = useState('');
  const [leadsStatus, setLeadsStatus] = useState('');
  const [leadsUser, setLeadsUser] = useState('');
  const [debouncedLeadsSearch, setDebouncedLeadsSearch] = useState('');
  const leadsSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setLeadsSearch = (s: string) => {
    setLeadsSearchRaw(s);
    if (leadsSearchTimer.current) clearTimeout(leadsSearchTimer.current);
    leadsSearchTimer.current = setTimeout(() => setDebouncedLeadsSearch(s), 400);
  };

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [loading, setLoading] = useState(true);
  const [isDeletingLead, setIsDeletingLead] = useState(false); // Add flag to prevent refetch during deletion
  
  const notificationContext = useNotifications();

  const fetchLeaves = useCallback(async () => {
    // Don't make API calls if no user is authenticated
    if (!user) {
      logger.log('No authenticated user, skipping leaves fetch');
      return [];
    }
    
    try {
      const response = await apiClient.getLeaves();
      const leavesData = Array.isArray(response) ? response : (response as any).results || [];
      const leavesList = leavesData.map(apiToLeave);
      setLeaves(leavesList);
      return leavesList;
    } catch (error: any) {
      logger.error('Error fetching leaves:', error);
      
      // Handle authentication errors
      if (error.message?.includes('401')) {
        logger.warn('Authentication failed while fetching leaves. Clearing tokens.');
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
      }
      
      return [];
    }
  }, [user]);

  const fetchProjects = useCallback(async () => {
    if (!user) return [];
    
    try {
      const response = await apiClient.getProjects({ page: 1, page_size: 2000 });
      const pageResults = response.results || (Array.isArray(response) ? response : []);
      const projectsList = pageResults.map(apiToProject);
      setProjects(projectsList);
      return projectsList;
    } catch (error: any) {
      logger.error('Error fetching projects:', error);
      if (error.message?.includes('401')) {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
      }
      return [];
    }
  }, [user]);

  const fetchLeads = useCallback(async () => {
    if (!user) return [];
    if (isDeletingLead) return [];
    
    try {
      const PAGE_SIZE = 50;
      const params: Record<string, any> = { page: leadsPage, page_size: PAGE_SIZE };
      if (debouncedLeadsSearch) params.search = debouncedLeadsSearch;
      if (leadsStatus) params.status = leadsStatus;
      if (leadsUser) params.user = leadsUser;

      const response = await apiClient.getLeads(params);
      
      if (Array.isArray(response)) {
        setLeads(response.map(apiToLead));
        setLeadsTotalCount(response.length);
        setLeadsTotalPages(1);
      } else if (response.results) {
        setLeads(response.results.map(apiToLead));
        setLeadsTotalCount(response.count || 0);
        setLeadsTotalPages(Math.ceil((response.count || 0) / PAGE_SIZE) || 1);
      }
      return leads;
    } catch (error: any) {
      logger.error('❌ Error fetching leads:', error);
      if (error.message?.includes('401')) {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
      }
      return [];
    }
  }, [user, isDeletingLead, leadsPage, debouncedLeadsSearch, leadsStatus, leadsUser]);

  const fetchTasks = useCallback(async () => {
    if (!user) return [];
    
    try {
      const response = await apiClient.getTasks({ page: 1, page_size: 10000 });
      const pageResults = response.results || (Array.isArray(response) ? response : []);
      const tasksList = pageResults.map(apiToTask);
      setTasks(tasksList);
      return tasksList;
    } catch (error: any) {
      logger.error('Error fetching tasks:', error);
      if (error.message?.includes('401')) {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
      }
      return [];
    }
  }, [user]);

  const fetchAnnouncements = useCallback(async () => {
    // Don't make API calls if no user is authenticated
    if (!user) {
      logger.log('🔍 [DataContext] No authenticated user, skipping announcements fetch');
      return [];
    }
    
    try {
      logger.log('🔍 [DataContext] Fetching announcements...');
      logger.log('🔍 [DataContext] User:', user?.email, 'Role:', user?.role);
      
      // Check localStorage for selected company
      const selectedCompanyStr = localStorage.getItem('selectedCompany');
      logger.log('🔍 [DataContext] Selected company from localStorage:', selectedCompanyStr);
      
      const response = await apiClient.getAnnouncements();
      logger.log('🔍 [DataContext] API Response:', response);
      
      // Handle paginated response from Django REST framework
      const announcementsData = Array.isArray(response) ? response : (response as any).results || [];
      logger.log('🔍 [DataContext] Announcements data:', announcementsData);
      
      // Transform Django announcement data to match frontend interface
      const transformedAnnouncements: Announcement[] = announcementsData.map((announcement: any) => ({
        id: announcement.id.toString(),
        title: announcement.title,
        message: announcement.message,
        priority: announcement.priority as 'low' | 'medium' | 'high',
        targetRoles: announcement.target_roles,
        assignedEmployeeIds: announcement.assigned_employee_ids || [],
        assignedEmployeeDetails: announcement.assigned_employee_details || [],
        document_url: announcement.document_url,
        document_name: announcement.document_name,
        createdByName: announcement.created_by_name,
        isActive: announcement.is_active,
        expiresAt: announcement.expires_at ? new Date(announcement.expires_at) : undefined,
        createdBy: announcement.created_by.toString(),
        createdAt: new Date(announcement.created_at),
      }));
      
      logger.log('🔍 [DataContext] Transformed announcements:', transformedAnnouncements);
      logger.log('🔍 [DataContext] Announcements with documents:', 
        transformedAnnouncements.filter(a => a.document_url || a.document_name)
      );
      
      setAnnouncements(transformedAnnouncements);
      return transformedAnnouncements;
    } catch (error: any) {
      logger.error('❌ [DataContext] Error fetching announcements:', error);
      
      // Handle authentication errors
      if (error.message?.includes('401')) {
        logger.warn('Authentication failed while fetching announcements. Clearing tokens.');
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
      }
      
      toast.error('Failed to fetch announcements');
      setAnnouncements([]);
      return [];
    }
  }, [user]);

  const refreshData = useCallback(async (showLoading = false) => {
    // Don't fetch data if no user is authenticated
    if (!user) {
      setLoading(false);
      return;
    }
    
    logger.log('🔄 Refreshing all data...', showLoading ? '(with loading)' : '(silent)');
    if (showLoading) {
      setLoading(true);
    }
    
    try {
      await Promise.all([
        fetchProjects(),
        fetchLeads(),
        fetchTasks(),
        fetchAnnouncements(),
        fetchLeaves(),
      ]);
      logger.log('✅ Data refresh completed successfully');
    } catch (error) {
      logger.error('❌ Error refreshing data:', error);
      
      // If we get authentication errors, it might mean tokens are invalid
      if (error instanceof Error && error.message.includes('401')) {
        logger.warn('Authentication failed during data refresh. Tokens may be invalid.');
      }
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  }, [fetchProjects, fetchLeads, fetchTasks, fetchAnnouncements, fetchLeaves, user]);

  // Auto-refresh data every 30 seconds - DISABLED to prevent form data loss
  // useEffect(() => {
  //   if (!user) return;

  //   const interval = setInterval(() => {
  //     refreshData();
  //   }, 30000); // 30 seconds

  //   return () => clearInterval(interval);
  // }, [user, refreshData]);

  // Initial fetch
  // Initial fetch when user changes - TEMPORARILY DISABLED TO TEST DELETION
  useEffect(() => {
    if (user) {
      logger.log('🔄 Initial data fetch triggered by user change');
      logger.log('👤 User role:', user.role);
      
      // Fetch data based on user role
      const fetchPromises: Promise<any>[] = [];
      
      // HR users only have access to announcements and leaves
      if (user.role === 'hr') {
        fetchPromises.push(fetchAnnouncements());
        fetchPromises.push(fetchLeaves());
      } 
      // Agents only have announcements (their data lives in the agent panel)
      else if (user.role === 'agent') {
        fetchPromises.push(fetchAnnouncements());
      }
      // All other roles (admin, manager, employee) have access to all modules
      else {
        fetchPromises.push(fetchProjects());
        fetchPromises.push(fetchLeads());
        fetchPromises.push(fetchTasks());
        fetchPromises.push(fetchAnnouncements());
        fetchPromises.push(fetchLeaves());
      }
      
      Promise.all(fetchPromises).then(() => {
        logger.log('✅ Initial data fetch completed');
        setLoading(false);
      }).catch((error) => {
        logger.error('❌ Error in initial data fetch:', error);
        setLoading(false);
      });
      setLoading(true);
    } else {
      setLoading(false);
    }
  }, [user]); // REMOVED OTHER DEPENDENCIES TO PREVENT REFETCH

  // Re-fetch leads when page/search/status/user changes
  useEffect(() => {
    if (user && user.role !== 'hr' && user.role !== 'agent') {
      fetchLeads();
    }
  }, [leadsPage, debouncedLeadsSearch, leadsStatus, leadsUser]);

  // Reset to page 1 when search/status/user filter changes
  useEffect(() => {
    setLeadsPage(1);
  }, [debouncedLeadsSearch, leadsStatus, leadsUser]);

  // Subscribe to WebSocket real-time updates
  useEffect(() => {
    if (!user) return;

    logger.log('🔌 Setting up WebSocket subscriptions for real-time updates...');

    const unsubscribers: (() => void)[] = [];

    // Import websocketService dynamically
    import('@/services/websocket.service').then(({ websocketService }) => {
      // Subscribe to lead events
      if (user.role !== 'hr') {
        unsubscribers.push(
          websocketService.on('lead_created', () => {
            logger.log('🔔 Lead created - refreshing leads...');
            fetchLeads();
          })
        );

        unsubscribers.push(
          websocketService.on('lead_deleted', () => {
            logger.log('🔔 Lead deleted - refreshing leads...');
            fetchLeads();
          })
        );

        // Subscribe to task events
        unsubscribers.push(
          websocketService.on('task_created', () => {
            logger.log('🔔 Task created - refreshing tasks...');
            fetchTasks();
          })
        );

        unsubscribers.push(
          websocketService.on('task_updated', () => {
            logger.log('🔔 Task updated - refreshing tasks...');
            fetchTasks();
          })
        );

        unsubscribers.push(
          websocketService.on('task_deleted', () => {
            logger.log('🔔 Task deleted - refreshing tasks...');
            fetchTasks();
          })
        );
      }

      // Subscribe to announcement events (all users)
      unsubscribers.push(
        websocketService.on('announcement', () => {
          logger.log('🔔 Announcement update - refreshing announcements...');
          fetchAnnouncements();
        })
      );

      // Subscribe to leave events
      unsubscribers.push(
        websocketService.on('status_update', (message) => {
          if (message.data?.entity === 'leave') {
            logger.log('🔔 Leave status updated - refreshing leaves...');
            fetchLeaves();
          }
        })
      );
    });

    // Cleanup subscriptions on unmount
    return () => {
      logger.log('🔌 Cleaning up WebSocket subscriptions...');
      unsubscribers.forEach(unsubscribe => unsubscribe?.());
    };
  }, [user, fetchLeads, fetchTasks, fetchAnnouncements, fetchLeaves]);

  // Function to add lead directly to state (for customer-to-lead conversion)
  const addLeadToState = useCallback((lead: Lead) => {
    setLeads(prev => [lead, ...prev]);
  }, []);

  const addLead = useCallback(async (lead: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>) => {
    const tempId = `temp-${Date.now()}`;
    const tempLead: Lead = {
      ...lead,
      id: tempId,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    let leadCreatedOnServer = false;

    try {
      setLeads(prev => [tempLead, ...prev]);

      const leadData: any = {
        name: lead.name,
        phone: lead.phone,
        email: lead.email || '',
        address: lead.address || '',
        requirement_type: lead.requirementType || 'apartment',
        bhk_requirement: lead.bhkRequirement || '2',
        budget_min: lead.budgetMin || 0,
        budget_max: lead.budgetMax || 0,
        description: lead.description || '',
        preferred_location: lead.preferredLocation || '',
        status: lead.status,
        source: lead.source || 'website',
        assigned_to: lead.assignedTo && lead.assignedTo !== '' ? lead.assignedTo : null,
        assigned_projects: lead.assignedProjects || [],
        assigned_project: lead.assignedProject || null,
        follow_up_date: lead.followUpDate?.toISOString() || null,
        company: (lead as any).company || (user?.company as any)?.id || user?.company || null,
      };

      const newLead = await apiClient.createLead(leadData);
      leadCreatedOnServer = true; // API succeeded — don't remove optimistic update on any subsequent error
      const convertedLead = apiToLead(newLead);
      setLeads(prev => prev.map(l => l.id === tempId ? convertedLead : l));

      // Background tasks — isolated, cannot affect success flow
      if (user) {
        logLeadActivity(user, 'created', lead.name).catch(err =>
          logger.error('Failed to log lead activity:', err)
        );
      }
      try {
        notificationContext?.addNotification?.({
          title: 'New Lead Created',
          message: `Lead "${lead.name}" has been created${lead.followUpDate ? ` with follow-up on ${lead.followUpDate.toLocaleDateString()}` : ''}`,
          type: 'lead',
          createdAt: new Date(),
        });
      } catch (notifErr) {
        logger.error('Failed to add notification:', notifErr);
      }

      toast.success('Lead created successfully');
    } catch (error: any) {
      logger.error('Error adding lead:', error);

      if (leadCreatedOnServer) {
        // Lead exists on server — just refresh to get the real record, don't show error
        logger.warn('Lead was created on server but post-processing failed. Refreshing...');
        fetchLeads();
        return;
      }

      // Lead was NOT created — remove optimistic update and show error
      setLeads(prev => prev.filter(l => l.id !== tempId));

      let errorMessage = 'Failed to add lead';
      if (error?.message) {
        try {
          const errorStr = error.message;
          if (errorStr.includes('UNIQUE constraint failed') || errorStr.includes('unique_together') || errorStr.includes('duplicate') || errorStr.includes('unique set')) {
            errorMessage = `A lead with phone number "${lead.phone}" already exists in this company`;
          } else if (errorStr.includes('HTTP error! status: 400')) {
            const match = errorStr.match(/details: ({.*})/);
            if (match) {
              try {
                const details = JSON.parse(match[1]);
                if (details.phone) errorMessage = `Phone: ${Array.isArray(details.phone) ? details.phone[0] : details.phone}`;
                else if (details.non_field_errors) errorMessage = Array.isArray(details.non_field_errors) ? details.non_field_errors[0] : details.non_field_errors;
                else if (details.error) errorMessage = details.error;
                else if (details.detail) errorMessage = details.detail;
                else errorMessage = JSON.stringify(details);
              } catch { errorMessage = 'Invalid data provided. Please check all fields.'; }
            } else { errorMessage = 'Invalid data provided. Please check all fields.'; }
          } else if (errorStr.includes('HTTP error! status: 403')) {
            errorMessage = 'You do not have permission to create leads';
          } else if (errorStr.includes('HTTP error! status: 401')) {
            errorMessage = 'Session expired. Please login again';
          } else if (errorStr.includes('HTTP error! status: 500')) {
            errorMessage = 'Server error. Please try again later';
          }
        } catch { /* ignore parse errors */ }
      }

      toast.error(errorMessage, {
        duration: 5000,
        description: 'Please check the information and try again',
      });
      throw error;
    }
  }, [notificationContext, user]);

  const updateLead = useCallback(async (id: string, data: Partial<Lead>) => {
    // Store original lead for rollback
    const originalLead = leads.find(l => l.id === id);
    if (!originalLead) {
      toast.error('Lead not found');
      return;
    }

    try {
      // Optimistic update - update UI immediately
      setLeads(prev =>
        prev.map(l => (l.id === id ? { ...l, ...data, updatedAt: new Date() } : l))
      );

      const updateData: any = {};
      if (data.name !== undefined) updateData.name = data.name;
      if (data.email !== undefined) updateData.email = data.email || '';
      if (data.phone !== undefined) updateData.phone = data.phone;
      if (data.address !== undefined) updateData.address = data.address;
      if (data.requirementType !== undefined) updateData.requirement_type = data.requirementType;
      if (data.bhkRequirement !== undefined) updateData.bhk_requirement = data.bhkRequirement;
      if (data.budgetMin !== undefined) updateData.budget_min = data.budgetMin;
      if (data.budgetMax !== undefined) updateData.budget_max = data.budgetMax;
      if (data.description !== undefined) updateData.description = data.description;
      if (data.preferredLocation !== undefined) updateData.preferred_location = data.preferredLocation;
      if (data.status !== undefined) updateData.status = data.status;
      if (data.source !== undefined) updateData.source = data.source;
      if (data.assignedTo !== undefined) updateData.assigned_to = data.assignedTo || null;
      if (data.assignedProjects !== undefined) updateData.assigned_projects = data.assignedProjects;
      if (data.assignedProject !== undefined) updateData.assigned_project = data.assignedProject;
      if (data.followUpDate !== undefined) {
        updateData.follow_up_date = data.followUpDate?.toISOString() || null;
      }

      // Update on server
      await apiClient.updateLead(parseInt(id), updateData);

      // Background activity logging (don't await)
      if (user) {
        const leadName = data.name || originalLead.name || 'Unknown Lead';
        logLeadActivity(user, 'updated', leadName).catch(err => 
          logger.error('Failed to log lead update activity:', err)
        );
      }

      toast.success('Lead updated successfully');
    } catch (error) {
      logger.error('Error updating lead:', error);
      
      // Rollback optimistic update on error
      setLeads(prev =>
        prev.map(l => (l.id === id ? originalLead : l))
      );
      
      toast.error('Failed to update lead');
      throw error;
    }
  }, [user, leads]);

  const deleteLead = useCallback(async (id: string) => {
    setIsDeletingLead(true); // Set flag to prevent refetch
    try {
      // Get lead details before deletion for activity logging
      // Use functional update to avoid dependency on leads array
      let leadToDelete: Lead | undefined;
      setLeads(prev => {
        leadToDelete = prev.find(l => l.id === id);
        return prev; // Don't change state yet
      });
      
      const leadName = leadToDelete?.name || 'Unknown Lead';
      
      const result = await apiClient.deleteLead(parseInt(id));
      
      setLeads(prev => {
        const newLeads = prev.filter(l => l.id !== id);
        return newLeads;
      });
      
      // Log activity after successful deletion
      if (user) {
        try {
          await logLeadActivity(user, 'deleted', leadName);
        } catch (activityError) {
          logger.error('Failed to log lead deletion activity:', activityError);
        }
      }
      
      toast.success('Lead deleted successfully');
    } catch (error) {
      logger.error('❌ Error deleting lead:', error);
      toast.error('Failed to delete lead');
      throw error;
    } finally {
      setIsDeletingLead(false); // Clear flag
    }
  }, [user]);

  const bulkDeleteLeads = useCallback(async (ids: string[]) => {
    setIsDeletingLead(true); // Set flag to prevent refetch
    try {
      const result = await apiClient.bulkDeleteLeads(ids.map(id => parseInt(id)));
      
      setLeads(prev => {
        const newLeads = prev.filter(l => !ids.includes(l.id));
        return newLeads;
      });
      
      // Log activity after successful deletion
      if (user && result.deleted_count > 0) {
        try {
          await logLeadActivity(user, 'deleted', `${result.deleted_count} leads (bulk)`);
        } catch (activityError) {
          logger.error('Failed to log bulk lead deletion activity:', activityError);
        }
      }
      
      // Show appropriate success message
      if (result.deleted_count === ids.length) {
        toast.success(`${result.deleted_count} leads deleted successfully`);
      } else if (result.deleted_count > 0) {
        toast.success(`${result.deleted_count} of ${ids.length} leads deleted successfully`);
        if (result.permission_errors?.length > 0) {
          logger.warn('Permission errors:', result.permission_errors);
        }
      } else {
        toast.error('No leads could be deleted');
      }
      
      return result;
    } catch (error) {
      logger.error('❌ Error bulk deleting leads:', error);
      toast.error('Failed to delete leads');
      throw error;
    } finally {
      setIsDeletingLead(false); // Clear flag
    }
  }, [user]); // Remove leads dependency to prevent recreation

  const bulkDeleteLeadsByFilter = useCallback(async (filters: { search?: string; status?: string; source?: string }) => {
    setIsDeletingLead(true);
    try {
      const result = await apiClient.bulkDeleteLeadsByFilter(filters);
      await fetchLeads();
      toast.success(`${result.deleted_count} leads deleted`);
      return result;
    } catch (error) {
      logger.error('❌ Error bulk deleting leads by filter:', error);
      toast.error('Failed to delete leads');
      throw error;
    } finally {
      setIsDeletingLead(false);
    }
  }, [fetchLeads]);

  const addTask = useCallback(async (task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>) => {
    // Generate temporary ID for optimistic update
    const tempId = `temp-${Date.now()}`;
    const tempTask: Task = {
      ...task,
      id: tempId,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    try {
      // Ensure we have a project to assign the task to
      if (!projects || projects.length === 0) {
        toast.error('No projects available. Please create a project first.');
        throw new Error('No projects available');
      }

      // Optimistic update - add task immediately to UI
      setTasks(prev => [tempTask, ...prev]);

      let leadId = null;
      
      // If the lead has an auto-generated ID (starts with 'lead_'), create it first
      if (task.lead && task.lead.id.startsWith('lead_')) {
        try {
          const leadData = {
            name: task.lead.name,
            phone: task.lead.phone,
            email: task.lead.email || '',
            address: task.lead.address || '',
            requirement_type: task.lead.requirementType,
            bhk_requirement: task.lead.bhkRequirement,
            budget_min: task.lead.budgetMin,
            budget_max: task.lead.budgetMax,
            description: task.lead.description || '',
            status: task.lead.status,
          };
          
          const newLead = await apiClient.createLead(leadData);
          leadId = newLead.id;
          
          // Update leads list with the new lead
          const convertedLead = apiToLead(newLead);
          setLeads(prev => [convertedLead, ...prev]);
          
          toast.success('New customer created successfully');
        } catch (error) {
          logger.error('Error creating lead:', error);
          toast.error('Failed to create customer');
          throw error;
        }
      } else if (task.lead) {
        // Use existing lead ID
        leadId = parseInt(task.lead.id);
      }

      const taskData = {
        title: `Task for ${task.lead?.name || 'Lead'}`,
        description: task.notes?.join('\n') || '',
        lead: leadId,
        status: task.status,
        priority: (task as any).priority || 'medium',
        project: task.assignedProject ? parseInt(task.assignedProject) : parseInt(projects[0].id),
        company: user?.company?.id,
        assigned_to: task.assignedTo ? parseInt(task.assignedTo) : null,
        due_date: task.nextActionDate?.toISOString() || null,
      };

      // Create task on server
      const newTask = await apiClient.createTask(taskData);
      const convertedTask = apiToTask(newTask);
      
      // Replace temporary task with real task
      setTasks(prev => prev.map(t => t.id === tempId ? convertedTask : t));

      // Background tasks (don't await these to avoid blocking UI)
      Promise.all([
        // Log activity in background
        user ? logTaskActivity(user, 'created', `for ${task.lead?.name || 'customer'}`).catch(err =>
          logger.error('Failed to log task activity:', err)
        ) : Promise.resolve(),
        
        // Add notification in background
        notificationContext?.addNotification ? Promise.resolve(
          notificationContext.addNotification({
            title: 'New Task Created',
            message: `Task has been created for ${task.lead?.name || 'customer'}`,
            type: 'task',
            createdAt: new Date(),
          })
        ) : Promise.resolve()
      ]);

      toast.success('Task created successfully');
    } catch (error) {
      logger.error('Error adding task:', error);
      
      // Remove optimistic update on error
      setTasks(prev => prev.filter(t => t.id !== tempId));
      
      toast.error('Failed to add task');
      throw error;
    }
  }, [notificationContext, projects, user]);

  const updateTask = useCallback(async (id: string, data: Partial<Task>) => {
    // Optimistic update — reflect change immediately
    const originalTask = tasks.find(t => t.id === id);
    setTasks(prev =>
      prev.map(t => (t.id === id ? { ...t, ...data, updatedAt: new Date() } : t))
    );

    try {
      const updateData: any = {};
      if (data.status !== undefined) updateData.status = data.status;
      if (data.nextActionDate !== undefined) updateData.due_date = data.nextActionDate?.toISOString();
      if (data.assignedProject !== undefined) {
        updateData.project = data.assignedProject ? parseInt(data.assignedProject) : null;
      }
      if (data.assignedTo !== undefined) updateData.assigned_to = data.assignedTo;
      
      // Handle notes - map to description field in backend
      if (data.notes !== undefined && data.notes.length > 0) {
        const latestNote = data.notes[data.notes.length - 1];
        updateData.description = latestNote.content;
      }

      await apiClient.updateTask(parseInt(id), updateData);

      // Log activity
      if (user && data.status) {
        const task = originalTask;
        const taskDetails = task?.lead?.name ? `for ${task.lead.name}` : 'task';
        try {
          await logTaskActivity(user, 'updated', `${taskDetails} status to ${data.status}`);
        } catch (activityError) {
          logger.error('Failed to log task update activity:', activityError);
        }
      }

      toast.success('Task updated successfully');
    } catch (error) {
      // Roll back on failure
      if (originalTask) {
        setTasks(prev => prev.map(t => (t.id === id ? originalTask : t)));
      }
      logger.error('Error updating task:', error);
      toast.error('Failed to update task');
      throw error;
    }
  }, [user, tasks]);

  const deleteTask = useCallback(async (id: string) => {
    try {
      await apiClient.deleteTask(parseInt(id));
      setTasks(prev => prev.filter(t => t.id !== id));
      // Don't show individual success toast for bulk operations
    } catch (error: any) {
      logger.error('Error deleting task:', error);
      
      // Check if it's a 404 error (task not found)
      if (error.message?.includes('404')) {
        // Task might have been already deleted, remove it from local state
        setTasks(prev => prev.filter(t => t.id !== id));
        logger.warn(`Task ${id} not found on server, removing from local state`);
      } else {
        // For other errors, show error message
        toast.error(`Failed to delete task ${id}`);
      }
      
      throw error; // Re-throw to let bulk delete handle it
    }
  }, []);

  const addProject = useCallback(async (project: Omit<Project, 'id' | 'createdAt'>) => {
    try {
      // Helper function to validate URL - match Django URLField validation
      const isValidUrl = (url: string) => {
        if (!url || !url.trim()) return false;
        
        const trimmedUrl = url.trim();
        
        // Must start with http:// or https://
        if (!trimmedUrl.startsWith('http://') && !trimmedUrl.startsWith('https://')) {
          return false;
        }
        
        try {
          const urlObj = new URL(trimmedUrl);
          // Additional checks to match Django's URLField validation
          return urlObj.protocol === 'http:' || urlObj.protocol === 'https:';
        } catch {
          return false;
        }
      };

      // Get company ID from user or selected company
      const companyId = user?.company?.id || (user?.company as any) || selectedCompany?.id;
      
      if (!companyId) {
        toast.error('Company information is missing. Please refresh and try again.');
        throw new Error('Company ID is required');
      }

      const projectData = {
        name: project.name,
        location: project.location || '',
        type: project.type || 'apartment',
        description: project.description || '',
        status: project.status,
        priceMin: project.priceMin || 0,
        priceMax: project.priceMax || 0,
        launchDate: project.launchDate.toISOString().split('T')[0],
        possessionDate: project.possessionDate?.toISOString().split('T')[0],
        towerDetails: project.towerDetails || '',
        amenities: Array.isArray(project.amenities) 
          ? project.amenities 
          : (project.amenities ? [project.amenities] : []),
        nearbyLandmarks: project.nearbyLandmarks || [],
        availability: project.availability || '',
        coverImage: project.coverImage && isValidUrl(project.coverImage) ? project.coverImage : '',
        blueprintImage: project.blueprintImage && isValidUrl(project.blueprintImage) ? project.blueprintImage : '',
        company: companyId, // REQUIRED: Add company field
        // Legacy fields for backward compatibility
        start_date: project.launchDate.toISOString().split('T')[0],
        end_date: project.possessionDate?.toISOString().split('T')[0],
        budget: project.priceMax || 0,
        cover_image: project.coverImage && isValidUrl(project.coverImage) ? project.coverImage : '',
        blueprint_image: project.blueprintImage && isValidUrl(project.blueprintImage) ? project.blueprintImage : '',
      };

      logger.log('🚀 Sending project data to API:', projectData);
      logger.log('🚀 Company ID:', companyId);
      logger.log('🚀 Availability in API payload:', projectData.availability);

      const newProject = await apiClient.createProject(projectData);
      logger.log('✅ Received project from API:', newProject);
      logger.log('✅ Availability in API response:', newProject.availability);
      
      const convertedProject = apiToProject(newProject);
      logger.log('✅ Converted project:', convertedProject);
      logger.log('✅ Availability after conversion:', convertedProject.availability);
      
      setProjects(prev => [convertedProject, ...prev]);

      toast.success('Project created successfully');
    } catch (error: any) {
      logger.error('Error adding project:', error);
      
      // Show more specific error message
      if (error.message?.includes('Company')) {
        toast.error('Failed to add project: Company information is missing');
      } else if (error.response?.data) {
        const errorData = error.response.data;
        const errorMessage = typeof errorData === 'string' 
          ? errorData 
          : errorData.detail || errorData.message || JSON.stringify(errorData);
        toast.error(`Failed to add project: ${errorMessage}`);
      } else {
        toast.error('Failed to add project');
      }
      throw error;
    }
  }, [user, selectedCompany]);

  const updateProject = useCallback(async (id: string, data: Partial<Project>) => {
    try {
      // Get the existing project to preserve the company field
      const existingProject = projects.find(p => p.id === id);
      const companyId = existingProject?.company || user?.company?.id || (user?.company as any) || selectedCompany?.id;
      
      const updateData: any = {};
      if (data.name !== undefined) updateData.name = data.name;
      if (data.location !== undefined) updateData.location = data.location;
      if (data.type !== undefined) updateData.type = data.type;
      if (data.description !== undefined) updateData.description = data.description;
      if (data.status !== undefined) updateData.status = data.status;
      if (data.priceMin !== undefined) updateData.priceMin = data.priceMin;
      if (data.priceMax !== undefined) updateData.priceMax = data.priceMax;
      if (data.launchDate !== undefined) updateData.launchDate = data.launchDate.toISOString().split('T')[0];
      if (data.possessionDate !== undefined) updateData.possessionDate = data.possessionDate.toISOString().split('T')[0];
      if (data.towerDetails !== undefined) updateData.towerDetails = data.towerDetails;
      if (data.amenities !== undefined) {
        updateData.amenities = Array.isArray(data.amenities) 
          ? data.amenities 
          : (data.amenities ? [data.amenities] : []);
      }
      if (data.nearbyLandmarks !== undefined) updateData.nearbyLandmarks = data.nearbyLandmarks;
      if (data.availability !== undefined) updateData.availability = data.availability;
      if (data.coverImage !== undefined) updateData.coverImage = data.coverImage;
      if (data.blueprintImage !== undefined) updateData.blueprintImage = data.blueprintImage;
      
      // Include company field - required by backend
      if (companyId) {
        updateData.company = companyId;
      }
      
      // Legacy fields for backward compatibility
      if (data.launchDate !== undefined) updateData.start_date = data.launchDate.toISOString().split('T')[0];
      if (data.possessionDate !== undefined) updateData.end_date = data.possessionDate.toISOString().split('T')[0];
      if (data.priceMax !== undefined) updateData.budget = data.priceMax;
      if (data.coverImage !== undefined) updateData.cover_image = data.coverImage;
      if (data.blueprintImage !== undefined) updateData.blueprint_image = data.blueprintImage;

      logger.log('🔄 Updating project with data:', updateData);
      logger.log('🔄 Availability in update payload:', updateData.availability);

      await apiClient.updateProject(parseInt(id), updateData);
      
      logger.log('✅ Project updated, updating local state');
      
      setProjects(prev =>
        prev.map(p => (p.id === id ? { ...p, ...data } : p))
      );

      toast.success('Project updated successfully');
    } catch (error) {
      logger.error('Error updating project:', error);
      toast.error('Failed to update project');
      throw error;
    }
  }, []);

  const deleteProject = useCallback(async (id: string) => {
    try {
      await apiClient.deleteProject(parseInt(id));
      setProjects(prev => prev.filter(p => p.id !== id));
      toast.success('Project deleted successfully');
    } catch (error) {
      logger.error('Error deleting project:', error);
      toast.error('Failed to delete project');
      throw error;
    }
  }, []);

  // Announcement functions
  const addAnnouncement = useCallback(async (announcement: Omit<Announcement, 'id' | 'createdAt' | 'createdBy'>) => {
    try {
      const announcementData: any = {
        title: announcement.title,
        message: announcement.message,
        priority: announcement.priority,
        target_roles: announcement.targetRoles,
        is_active: announcement.isActive,
        expires_at: announcement.expiresAt?.toISOString() || null,
      };

      // Add company ID from authenticated user
      if (user?.company?.id) {
        announcementData.company = user.company.id;
      }

      // Add assigned employees if provided (for managers)
      if (announcement.assignedEmployeeIds && announcement.assignedEmployeeIds.length > 0) {
        announcementData.assigned_employee_ids = announcement.assignedEmployeeIds;
      }
      
      const response = await apiClient.createAnnouncement(announcementData);
      
      // Transform response and add to state
      const newAnnouncement: Announcement = {
        id: response.id.toString(),
        title: response.title,
        message: response.message,
        priority: response.priority,
        targetRoles: response.target_roles,
        assignedEmployeeIds: response.assigned_employee_ids || [],
        assignedEmployeeDetails: response.assigned_employee_details || [],
        createdByName: response.created_by_name,
        isActive: response.is_active,
        expiresAt: response.expires_at ? new Date(response.expires_at) : undefined,
        createdBy: response.created_by.toString(),
        createdAt: new Date(response.created_at),
      };
      
      setAnnouncements(prev => [newAnnouncement, ...prev]);
      toast.success('Announcement created successfully');
    } catch (error: any) {
      logger.error('Error creating announcement:', error);
      toast.error('Failed to create announcement');
      throw error;
    }
  }, []);

  const updateAnnouncement = useCallback(async (id: string, data: Partial<Announcement>) => {
    try {
      const announcementData: any = {};
      
      if (data.title !== undefined) announcementData.title = data.title;
      if (data.message !== undefined) announcementData.message = data.message;
      if (data.priority !== undefined) announcementData.priority = data.priority;
      if (data.targetRoles !== undefined) announcementData.target_roles = data.targetRoles;
      if (data.isActive !== undefined) announcementData.is_active = data.isActive;
      if (data.expiresAt !== undefined) announcementData.expires_at = data.expiresAt?.toISOString() || null;
      if (data.assignedEmployeeIds !== undefined) announcementData.assigned_employee_ids = data.assignedEmployeeIds;
      
      const response = await apiClient.updateAnnouncement(parseInt(id), announcementData);
      
      // Transform response and update state
      const updatedAnnouncement: Announcement = {
        id: response.id.toString(),
        title: response.title,
        message: response.message,
        priority: response.priority,
        targetRoles: response.target_roles,
        assignedEmployeeIds: response.assigned_employee_ids || [],
        assignedEmployeeDetails: response.assigned_employee_details || [],
        createdByName: response.created_by_name,
        isActive: response.is_active,
        expiresAt: response.expires_at ? new Date(response.expires_at) : undefined,
        createdBy: response.created_by.toString(),
        createdAt: new Date(response.created_at),
      };
      
      setAnnouncements(prev => prev.map(a => a.id === id ? updatedAnnouncement : a));
      toast.success('Announcement updated successfully');
    } catch (error: any) {
      logger.error('Error updating announcement:', error);
      toast.error('Failed to update announcement');
      throw error;
    }
  }, []);

  const deleteAnnouncement = useCallback(async (id: string) => {
    try {
      await apiClient.deleteAnnouncement(parseInt(id));
      setAnnouncements(prev => prev.filter(a => a.id !== id));
      toast.success('Announcement deleted successfully');
    } catch (error: any) {
      logger.error('Error deleting announcement:', error);
      
      // Handle 404 errors (announcement already deleted)
      if (error.message.includes('404')) {
        // Remove from frontend state anyway since it doesn't exist on backend
        setAnnouncements(prev => prev.filter(a => a.id !== id));
        toast.success('Announcement removed');
        // Refresh data to ensure sync
        await fetchAnnouncements();
      } else {
        toast.error('Failed to delete announcement');
        throw error;
      }
    }
  }, [fetchAnnouncements]);

  const toggleAnnouncementActive = useCallback(async (id: string) => {
    try {
      const response = await apiClient.toggleAnnouncementActive(parseInt(id));
      
      // Transform response and update state
      const updatedAnnouncement: Announcement = {
        id: response.id.toString(),
        title: response.title,
        message: response.message,
        priority: response.priority,
        targetRoles: response.target_roles,
        isActive: response.is_active,
        expiresAt: response.expires_at ? new Date(response.expires_at) : undefined,
        createdBy: response.created_by.toString(),
        createdAt: new Date(response.created_at),
      };
      
      setAnnouncements(prev => prev.map(a => a.id === id ? updatedAnnouncement : a));
      toast.success('Announcement updated successfully');
    } catch (error: any) {
      logger.error('Error updating announcement:', error);
      toast.error('Failed to update announcement');
      throw error;
    }
  }, []);

  // Leave functions
  const addLeave = useCallback(async (leave: Omit<Leave, 'id' | 'createdAt'>) => {
    try {
      const leaveData = {
        leave_type: leave.type,
        start_date: leave.startDate.toISOString().split('T')[0],
        end_date: leave.endDate.toISOString().split('T')[0],
        reason: leave.reason,
      };
      
      const newLeave = await apiClient.createLeave(leaveData);
      const convertedLeave = apiToLeave(newLeave);
      setLeaves(prev => [convertedLeave, ...prev]);
      
      // Log activity
      if (user) {
        const duration = Math.ceil((leave.endDate.getTime() - leave.startDate.getTime()) / (1000 * 60 * 60 * 24));
        await logLeaveActivity(user, 'created', `${leave.type} leave for ${duration} days`);
      }
      
      toast.success('Leave request submitted successfully');
    } catch (error: any) {
      logger.error('Error creating leave:', error);
      toast.error('Failed to submit leave request');
      throw error;
    }
  }, [user]);

  const updateLeave = useCallback(async (id: string, data: Partial<Leave>) => {
    try {
      const updateData: any = {};
      if (data.type !== undefined) updateData.leave_type = data.type;
      if (data.startDate !== undefined) updateData.start_date = data.startDate.toISOString().split('T')[0];
      if (data.endDate !== undefined) updateData.end_date = data.endDate.toISOString().split('T')[0];
      if (data.reason !== undefined) updateData.reason = data.reason;
      if (data.status !== undefined) updateData.status = data.status;

      const updatedLeave = await apiClient.updateLeave(parseInt(id), updateData);
      const convertedLeave = apiToLeave(updatedLeave);
      
      setLeaves(prev => prev.map(l => l.id === id ? convertedLeave : l));
      toast.success('Leave updated successfully');
    } catch (error: any) {
      logger.error('Error updating leave:', error);
      toast.error('Failed to update leave');
      throw error;
    }
  }, []);

  const deleteLeave = useCallback(async (id: string) => {
    try {
      await apiClient.deleteLeave(parseInt(id));
      setLeaves(prev => prev.filter(l => l.id !== id));
      toast.success('Leave deleted successfully');
    } catch (error: any) {
      logger.error('Error deleting leave:', error);
      toast.error('Failed to delete leave');
      throw error;
    }
  }, []);

  const approveLeave = useCallback(async (id: string) => {
    try {
      const updatedLeave = await apiClient.approveLeave(parseInt(id));
      const convertedLeave = apiToLeave(updatedLeave);
      
      setLeaves(prev => prev.map(l => l.id === id ? convertedLeave : l));
      toast.success('Leave approved successfully');
    } catch (error: any) {
      logger.error('Error approving leave:', error);
      toast.error('Failed to approve leave');
      throw error;
    }
  }, []);

  const rejectLeave = useCallback(async (id: string, reason?: string) => {
    try {
      const updatedLeave = await apiClient.rejectLeave(parseInt(id), reason);
      const convertedLeave = apiToLeave(updatedLeave);
      
      setLeaves(prev => prev.map(l => l.id === id ? convertedLeave : l));
      toast.success('Leave rejected successfully');
    } catch (error: any) {
      logger.error('Error rejecting leave:', error);
      toast.error('Failed to reject leave');
      throw error;
    }
  }, []);

  const value = {
    leads,
    leadsPage,
    leadsTotalPages,
    leadsTotalCount,
    leadsSearch,
    leadsStatus,
    leadsUser,
    setLeadsPage,
    setLeadsSearch,
    setLeadsStatus,
    setLeadsUser,
    tasks,
    projects,
    announcements,
    leaves,
    loading,
    refreshData,
    addLeadToState,
    addLead,
    updateLead,
    deleteLead,
    bulkDeleteLeads, // Add bulk delete function
    bulkDeleteLeadsByFilter,
    addTask,
    updateTask,
    deleteTask,
    addProject,
    updateProject,
    deleteProject,
    addAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    toggleAnnouncementActive,
    addLeave,
    updateLeave,
    deleteLeave,
    approveLeave,
    rejectLeave,
  };

  return (
    <DataContext.Provider value={value}>
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
}