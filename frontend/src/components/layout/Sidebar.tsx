import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContextDjango';
import { useAppSettings } from '@/contexts/AppSettingsContext';
import { useCompany } from '@/contexts/CompanyContext';
import { cn } from '@/lib/utils';
import { apiClient } from '@/lib/api';
import {
  DashboardIcon,
  UsersIcon,
  LeadsIcon,
  TasksIcon,
  ProjectsIcon,
  CalendarIcon,
  ReportsIcon,
  SettingsIcon,
  ActivityIcon,
  LogoutIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  BuildingIcon,
  PhoneIcon,
  MegaphoneIcon,
} from '@/components/icons';
import { UserCircle, BarChart, Share2, FileText, Mail, TrendingUp, Target, ChevronDown, ChevronRight, Gift, Calculator, ClipboardList, Inbox } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { ASECustomerService } from '@/services/ase-customer.service';

interface NavItem {
  label: string;
  icon: React.ElementType;
  href: string;
  roles: ('admin' | 'manager' | 'employee' | 'hr' | 'agent')[];
}

interface MenuGroup {
  label: string;
  items: NavItem[];
  collapsible: boolean;
  defaultOpen?: boolean;
}

interface SidebarProps {
  onNavigate?: () => void;
}

export default function Sidebar({ onNavigate }: SidebarProps) {
  const { user, logout } = useAuth();
  const { settings } = useAppSettings();
  const { selectedCompany } = useCompany();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    'System Management': false,
    'Common': false,
    'ASE Technologies': false,
    'Eswari Group': false,
    'Eswari Capital': false,
    'Agent Data': false,
  });
  const [overdueCount, setOverdueCount] = useState(0);
  const [pendingUsersCount, setPendingUsersCount] = useState(0);
  const [agentNewCount, setAgentNewCount] = useState(0);
  const navRef = useRef<HTMLElement>(null);
  
  // Auto-expand group containing current active page
  useEffect(() => {
    if (!user) return;
    
    const basePath = roleRouteMap[user.role] || '/login';
    const currentPath = location.pathname;
    
    // Find which group contains the active page
    let activeGroupLabel = '';
    
    // Check Agent Data routes (admin)
    if (currentPath.includes('/agent-data')) {
      activeGroupLabel = 'Agent Data';
    }
    // Check ASE Technologies routes
    else if (currentPath.includes('/ase-')) {
      activeGroupLabel = 'ASE Technologies';
    }
    // Check Eswari Group routes  
    else if (currentPath.includes('/customers') || currentPath.includes('/leads') || 
             currentPath.includes('/tasks') || currentPath.includes('/projects') ||
             currentPath.includes('/reports') || currentPath.includes('/activity') ||
             currentPath.includes('/conversion-analytics') || currentPath.includes('/eswari-')) {
      activeGroupLabel = 'Eswari Group';
    }
    // Check Eswari Capital routes
    else if (currentPath.includes('/capital-')) {
      activeGroupLabel = 'Eswari Capital';
    }
    // Check Common routes
    else if (currentPath.includes('/announcements') || currentPath.includes('/birthdays') ||
             currentPath.includes('/holidays') || currentPath.includes('/leaves')) {
      activeGroupLabel = 'Common';
    }
    // Check System Management routes
    else if (currentPath.includes('/unified-analytics') || currentPath.includes('/users') ||
             currentPath.includes('/pending-users') || currentPath.includes('/companies') ||
             currentPath.includes('/branding')) {
      activeGroupLabel = 'System Management';
    }
    
    // If we found an active group, expand it
    if (activeGroupLabel) {
      setExpandedGroups(prev => ({
        ...prev,
        [activeGroupLabel]: true,
      }));
    }
  }, [location.pathname, user]);

  // Restore scroll position on mount
  useEffect(() => {
    const savedScrollPosition = sessionStorage.getItem('sidebarScrollPosition');
    if (savedScrollPosition && navRef.current) {
      navRef.current.scrollTop = parseInt(savedScrollPosition, 10);
    }
  }, []);

  // Save scroll position on scroll
  useEffect(() => {
    const handleScroll = () => {
      if (navRef.current) {
        sessionStorage.setItem('sidebarScrollPosition', navRef.current.scrollTop.toString());
      }
    };

    const navElement = navRef.current;
    if (navElement) {
      navElement.addEventListener('scroll', handleScroll);
      return () => navElement.removeEventListener('scroll', handleScroll);
    }
  }, []);

  // Fetch overdue follow-up count for ASE users
  useEffect(() => {
    if (!user || user.role === 'hr') return;
    const isASE = (user?.company?.code === 'ASE_TECH' || user?.company?.code === 'ASE') ||
      (user.role === 'admin');
    if (!isASE) return;
    ASECustomerService.getOverdueCount()
      .then(count => setOverdueCount(count))
      .catch(() => {});
    // Refresh every 5 minutes
    const interval = setInterval(() => {
      ASECustomerService.getOverdueCount()
        .then(count => setOverdueCount(count))
        .catch(() => {});
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [user]);

  // Fetch pending users count for admins
  useEffect(() => {
    if (!user || user.role !== 'admin') return;
    
    const fetchPendingCount = async () => {
      try {
        const data = await apiClient.get('/auth/users/pending/');
        // The response has a 'users' array
        const users = data?.users || [];
        setPendingUsersCount(users.length);
      } catch (error) {
        console.error('Error fetching pending users count:', error);
      }
    };

    fetchPendingCount();
    
    // Refresh every 30 seconds
    const interval = setInterval(fetchPendingCount, 30 * 1000);

    // Also refresh immediately when a user is approved/rejected
    const handlePendingUpdate = () => fetchPendingCount();
    window.addEventListener('pendingUsersUpdated', handlePendingUpdate);

    return () => {
      clearInterval(interval);
      window.removeEventListener('pendingUsersUpdated', handlePendingUpdate);
    };
  }, [user]);

  // Count of agent submissions waiting for the admin
  useEffect(() => {
    if (!user || user.role !== 'admin') return;

    const fetchAgentCount = async () => {
      try {
        const data = await apiClient.get('/agent-data/stats/');
        setAgentNewCount(data?.new || 0);
      } catch {
        // badge is optional, ignore errors
      }
    };

    fetchAgentCount();
    const interval = setInterval(fetchAgentCount, 30 * 1000);
    const handleUpdate = () => fetchAgentCount();
    window.addEventListener('agentDataUpdated', handleUpdate);

    return () => {
      clearInterval(interval);
      window.removeEventListener('agentDataUpdated', handleUpdate);
    };
  }, [user]);

  // Get user's company code to determine which menu to show
  const userCompanyCode = user?.company?.code || selectedCompany?.code || '';
  const isASETechnologies = userCompanyCode === 'ASE_TECH' || userCompanyCode === 'ASE';
  const isEswariGroup = userCompanyCode === 'ESWARI' || userCompanyCode === 'ESWARI_GROUP';
  const isEswariCapital = userCompanyCode === 'ESWARI_CAP';

  // Admin-only items (shown for all companies at the top)
  const adminOnlyItems: NavItem[] = [
    { label: 'Unified Analytics', icon: BarChart, href: '/unified-analytics', roles: ['admin'] },
    { label: 'Employees', icon: UsersIcon, href: '/users', roles: ['admin'] },
    { label: 'Pending Users', icon: UserCircle, href: '/pending-users', roles: ['admin'] },
    { label: 'Companies', icon: BuildingIcon, href: '/companies', roles: ['admin'] },
    { label: 'Branding', icon: SettingsIcon, href: '/branding', roles: ['admin'] },
  ];

  // Agent Data (admin): data collected by agents, waiting to be assigned to employees
  const agentDataItems: NavItem[] = [
    { label: 'Agent Data', icon: Inbox, href: '/agent-data', roles: ['admin'] },
  ];

  // Agent panel navigation
  const agentNavItems: NavItem[] = [
    { label: 'Dashboard', icon: DashboardIcon, href: '', roles: ['agent'] },
    { label: 'My Data', icon: ClipboardList, href: '/my-data', roles: ['agent'] },
    { label: 'Announcements', icon: MegaphoneIcon, href: '/announcements', roles: ['agent'] },
  ];

  // Common sections (appear in both ASE and Eswari)
  const commonNavItems: NavItem[] = [
    { label: 'Announcements', icon: MegaphoneIcon, href: '/announcements', roles: ['admin', 'manager', 'employee'] },
    { label: 'Birthday Calendar', icon: Gift, href: '/birthdays', roles: ['admin', 'hr'] },
    { label: 'Holidays', icon: CalendarIcon, href: '/holidays', roles: ['admin', 'manager', 'employee'] },
    { label: 'Leaves', icon: CalendarIcon, href: '/leaves', roles: ['admin', 'manager', 'employee'] },
  ];

  // ASE Technologies specific sections
  const aseSpecificItems: NavItem[] = [
    { label: 'Dashboard', icon: DashboardIcon, href: '/ase-dashboard', roles: ['admin', 'manager', 'employee'] },
    { label: 'Employees', icon: UsersIcon, href: '/ase-employees', roles: ['admin'] },
    { label: 'Calls', icon: PhoneIcon, href: '/ase-customers', roles: ['admin', 'manager', 'employee'] },
    { label: 'Leads', icon: LeadsIcon, href: '/ase-leads', roles: ['admin', 'manager', 'employee'] },
    { label: 'Tasks', icon: TasksIcon, href: '/ase-tasks', roles: ['admin', 'manager', 'employee'] },
    { label: 'Reports', icon: ReportsIcon, href: '/ase-reports', roles: ['admin', 'manager'] },
    { label: 'Activity', icon: ActivityIcon, href: '/ase-activity', roles: ['admin', 'manager'] },
  ];

  // Eswari Group specific sections (CRM + Reports + Activity)
  const eswariSpecificItems: NavItem[] = [
    { label: 'Employees', icon: UsersIcon, href: '/eswari-employees', roles: ['admin'] },
    { label: 'Calls', icon: PhoneIcon, href: '/customers', roles: ['admin', 'manager', 'employee'] },
    { label: 'Leads', icon: LeadsIcon, href: '/leads', roles: ['admin', 'manager', 'employee'] },
    { label: 'Conversion Analytics', icon: TrendingUp, href: '/conversion-analytics', roles: ['admin', 'manager', 'employee'] },
    { label: 'Tasks', icon: TasksIcon, href: '/tasks', roles: ['admin', 'manager', 'employee'] },
    { label: 'Projects', icon: ProjectsIcon, href: '/projects', roles: ['admin', 'manager', 'employee'] },
    { label: 'Reports', icon: ReportsIcon, href: '/reports', roles: ['admin', 'manager'] },
    { label: 'Activity', icon: ActivityIcon, href: '/activity', roles: ['admin', 'manager'] },
  ];

  // HR-specific navigation items
  const hrNavItems: NavItem[] = [
    { label: 'Dashboard', icon: DashboardIcon, href: '', roles: ['hr'] },
    { label: 'Announcements', icon: MegaphoneIcon, href: '/announcements', roles: ['hr'] },
    { label: 'Employees', icon: UsersIcon, href: '/employees', roles: ['hr'] },
    { label: 'Birthday Calendar', icon: Gift, href: '/birthdays', roles: ['hr'] },
    { label: 'Leaves', icon: CalendarIcon, href: '/leaves', roles: ['hr'] },
    { label: 'Holidays', icon: CalendarIcon, href: '/holidays', roles: ['hr'] },
    { label: 'Reports', icon: BarChart, href: '/reports', roles: ['hr'] },
  ];

  // Settings nav item — shown for all roles
  const settingsNavItem: NavItem = {
    label: 'Settings',
    icon: SettingsIcon,
    href: '/settings',
    roles: ['admin', 'manager', 'employee', 'hr', 'agent'],
  };

  if (!user) return null;

  // Map Django roles to frontend routes
  const roleRouteMap: Record<string, string> = {
    'admin': '/admin',
    'manager': '/manager',
    'employee': '/staff',  // Map employee role to staff route
    'team_lead': '/staff',  // team_lead uses same staff panel
    'hr': '/hr',
    'agent': '/agent'
  };
  
  // Override basePath for team members — no longer used, teams removed for ASE Tech
  let basePath = roleRouteMap[user.role] || '/login';
  
  // Determine which menu groups to show based on role and company
  let menuGroups: MenuGroup[];
  
  if (user.role === 'hr') {
    menuGroups = [
      { label: '', items: [...hrNavItems, settingsNavItem], collapsible: false }
    ];
  } else if (user.role === 'agent') {
    menuGroups = [
      { label: '', items: [...agentNavItems, settingsNavItem], collapsible: false }
    ];
  } else if (user.role === 'admin') {
    const dashboardItem: NavItem = { label: 'Dashboard', icon: DashboardIcon, href: '', roles: ['admin'] };
    
    menuGroups = [
      { label: '', items: [dashboardItem], collapsible: false },
      { label: 'Common', items: commonNavItems, collapsible: true, defaultOpen: true },
      { label: 'ASE Technologies', items: aseSpecificItems, collapsible: true, defaultOpen: true },
      { label: 'Eswari Group', items: eswariSpecificItems, collapsible: true, defaultOpen: true },
      { label: 'Eswari Capital', items: [
        { label: 'Employees', icon: UsersIcon, href: '/capital-employees', roles: ['admin'] },
        { label: 'Calls', icon: PhoneIcon, href: '/capital-customers', roles: ['admin'] },
        { label: 'Leads', icon: LeadsIcon, href: '/capital-leads', roles: ['admin'] },
        { label: 'Loans', icon: BarChart, href: '/capital-loans', roles: ['admin'] },
        { label: 'Services', icon: FileText, href: '/capital-services', roles: ['admin'] },
        { label: 'Tasks', icon: TasksIcon, href: '/capital-tasks', roles: ['admin'] },
        { label: 'Tools', icon: Calculator, href: '/capital-tools', roles: ['admin'] },
        { label: 'Reports', icon: ReportsIcon, href: '/capital-reports', roles: ['admin'] },
        { label: 'Activity', icon: ActivityIcon, href: '/capital-activity', roles: ['admin'] },
      ], collapsible: true, defaultOpen: true },
      { label: 'Agent Data', items: agentDataItems, collapsible: true, defaultOpen: true },
      { label: 'System Management', items: adminOnlyItems, collapsible: true, defaultOpen: true },
      { label: '', items: [settingsNavItem], collapsible: false },
    ];
  } else {
    const dashboardItem: NavItem = { 
      label: 'Dashboard', 
      icon: DashboardIcon, 
      // For ASE Technologies employees/managers, go to ASE dashboard
      href: isASETechnologies ? '/ase-dashboard' : '', 
      roles: ['manager', 'employee'] 
    };
    
    let companySpecific: NavItem[];
    let companyLabel: string;
    
    if (isASETechnologies) {
      companySpecific = aseSpecificItems;
      companyLabel = 'ASE Technologies';
    } else if (isEswariGroup) {
      companySpecific = eswariSpecificItems;
      companyLabel = 'Eswari Group';
    } else if (isEswariCapital) {
      companySpecific = [
        { label: 'Calls', icon: PhoneIcon, href: '/capital-customers', roles: ['admin', 'manager', 'employee'] },
        { label: 'Leads', icon: LeadsIcon, href: '/capital-leads', roles: ['admin', 'manager', 'employee'] },
        { label: 'Loans', icon: BarChart, href: '/capital-loans', roles: ['admin', 'manager', 'employee'] },
        { label: 'Services', icon: FileText, href: '/capital-services', roles: ['admin', 'manager', 'employee'] },
        { label: 'Tasks', icon: TasksIcon, href: '/capital-tasks', roles: ['admin', 'manager', 'employee'] },
        { label: 'Tools', icon: Calculator, href: '/capital-tools', roles: ['admin', 'manager', 'employee'] },
      ];
      companyLabel = 'Eswari Capital';
    } else {
      companySpecific = eswariSpecificItems;
      companyLabel = 'Eswari Group';
    }
    
    menuGroups = [
      { label: '', items: isEswariCapital
        ? [dashboardItem,
            { label: 'Announcements', icon: MegaphoneIcon, href: '/announcements', roles: ['admin', 'manager', 'employee'] as ('admin' | 'manager' | 'employee' | 'hr')[] },
            { label: 'Holidays', icon: CalendarIcon, href: '/holidays', roles: ['admin', 'manager', 'employee'] as ('admin' | 'manager' | 'employee' | 'hr')[] },
            ...companySpecific,
            { label: 'Leaves', icon: CalendarIcon, href: '/leaves', roles: ['admin', 'manager', 'employee'] as ('admin' | 'manager' | 'employee' | 'hr')[] },
            { label: 'Reports', icon: ReportsIcon, href: '/capital-reports', roles: ['admin', 'manager'] as ('admin' | 'manager' | 'employee' | 'hr')[] },
            { label: 'Activity', icon: ActivityIcon, href: '/capital-activity', roles: ['admin', 'manager'] as ('admin' | 'manager' | 'employee' | 'hr')[] },
            settingsNavItem]
        : [dashboardItem, ...commonNavItems, ...companySpecific.filter(item => item.label !== 'Dashboard'), settingsNavItem],
        collapsible: false }
    ];
  }

  const toggleGroup = (groupLabel: string) => {
    setExpandedGroups(prev => {
      const isCurrentlyOpen = prev[groupLabel];
      // Close all groups, then toggle the clicked one (accordion behavior)
      const allClosed: Record<string, boolean> = {};
      Object.keys(prev).forEach(key => { allClosed[key] = false; });
      return {
        ...allClosed,
        [groupLabel]: !isCurrentlyOpen,
      };
    });
  };

  const handleNavClick = () => {
    onNavigate?.();
  };

  const handleLogout = async () => {
    await logout();
  };

  return (
    <aside 
      className={cn(
        "glass-sidebar flex flex-col transition-all duration-300 ease-in-out",
        "h-full",
        collapsed ? "w-20" : "w-72 lg:w-64"
      )}
    >
      {/* Logo */}
      <div className="p-3 md:p-4 border-b border-sidebar-border">
        <Link to={basePath} className="flex items-center gap-3" onClick={handleNavClick}>
          {/* For employees/managers: Show company logo, for admin/hr: show global logo */}
          {user.role !== 'admin' && user.role !== 'hr' && user.role !== 'agent' ? (
            // Employee/Manager: Show company branding
            selectedCompany?.logo_url ? (
              <img 
                src={`${selectedCompany.logo_url}?t=${Date.now()}`} 
                alt={selectedCompany.name} 
                className="w-10 h-10 object-contain rounded-xl shrink-0" 
                key={selectedCompany.logo_url}
              />
            ) : user.company?.logo_url ? (
              <img 
                src={`${user.company.logo_url}?t=${Date.now()}`} 
                alt={user.company.name} 
                className="w-10 h-10 object-contain rounded-xl shrink-0" 
                key={user.company.logo_url}
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-sidebar-primary flex items-center justify-center shrink-0">
                <BuildingIcon className="w-5 h-5 text-sidebar-primary-foreground" />
              </div>
            )
          ) : (
            // Admin/HR: Show global logo
            settings?.logo_url ? (
              <img 
                src={`${settings.logo_url}?t=${Date.now()}`} 
                alt={settings.app_name} 
                className="w-10 h-10 object-contain rounded-xl shrink-0" 
                style={{ padding: 0 }}
                key={settings.logo_url}
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-sidebar-primary flex items-center justify-center shrink-0">
                <BuildingIcon className="w-5 h-5 text-sidebar-primary-foreground" />
              </div>
            )
          )}
          {!collapsed && (
            <span className="text-lg md:text-xl font-bold text-sidebar-foreground animate-fade-in">
              {/* Show company name for employees/managers, global app name for admin/hr */}
              {user.role !== 'admin' && user.role !== 'hr' && user.role !== 'agent'
                ? (selectedCompany?.name || user.company?.name || 'CRM')
                : (settings?.app_name || 'PropertyCRM')}
            </span>
          )}
        </Link>
        

      </div>

      {/* Navigation */}
      <nav ref={navRef} className="flex-1 p-2 md:p-3 space-y-0.5 overflow-y-auto">
        {menuGroups.map((group, groupIndex) => {
          const filteredItems = group.items.filter(item => 
            item.roles.includes(user.role as 'admin' | 'manager' | 'employee' | 'hr' | 'agent')
          );
          
          if (filteredItems.length === 0) return null;
          
          const isExpanded = expandedGroups[group.label] === true;
          
          return (
            <div key={group.label || `group-${groupIndex}`} className="space-y-1">
              {/* Group Header */}
              {group.collapsible && !collapsed && (
                <>
                  {groupIndex > 0 && (
                    <div className="my-3 border-t border-sidebar-border/30" />
                  )}
                  <button
                    onClick={() => toggleGroup(group.label)}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-sidebar-foreground/60 hover:text-sidebar-foreground transition-colors"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 shrink-0" color="#d4d4d8" />
                    ) : (
                      <ChevronRight className="w-4 h-4 shrink-0" color="#d4d4d8" />
                    )}
                    <span className="uppercase tracking-wider">{group.label}</span>
                  </button>
                </>
              )}
              
              {/* Group Items */}
              {(!group.collapsible || isExpanded) && filteredItems.map((item) => {
                const isActive = location.pathname === `${basePath}${item.href}` || 
                  (item.href === '' && location.pathname === basePath);
                const showOverdueBadge = item.href === '/ase-customers' && overdueCount > 0;
                const showPendingBadge = item.href === '/pending-users' && pendingUsersCount > 0;
                const showAgentBadge = item.href === '/agent-data' && agentNewCount > 0;
                
                return (
                  <Link
                    key={item.label}
                    to={`${basePath}${item.href}`}
                    onClick={handleNavClick}
                    className={cn(
                      "nav-link relative",
                      isActive && "nav-link-active",
                      collapsed && "justify-center px-3",
                      group.collapsible && !collapsed && "ml-2"
                    )}
                  >
                    <item.icon className="w-5 h-5 shrink-0" color="#d4d4d8" />
                    {!collapsed && <span className="text-sidebar-foreground/80">{item.label}</span>}
                    {showOverdueBadge && (
                      <span className={cn(
                        "ml-auto flex items-center justify-center rounded-full bg-red-500 text-white font-bold leading-none",
                        collapsed ? "absolute -top-1 -right-1 w-4 h-4 text-[9px]" : "min-w-[18px] h-[18px] px-1 text-[10px]"
                      )}>
                        {overdueCount > 99 ? '99+' : overdueCount}
                      </span>
                    )}
                    {showPendingBadge && (
                      <span className={cn(
                        "ml-auto flex items-center justify-center rounded-full bg-yellow-500 text-white font-bold leading-none",
                        collapsed ? "absolute -top-1 -right-1 w-4 h-4 text-[9px]" : "min-w-[18px] h-[18px] px-1 text-[10px]"
                      )}>
                        {pendingUsersCount > 99 ? '99+' : pendingUsersCount}
                      </span>
                    )}
                    {showAgentBadge && (
                      <span className={cn(
                        "ml-auto flex items-center justify-center rounded-full bg-blue-500 text-white font-bold leading-none",
                        collapsed ? "absolute -top-1 -right-1 w-4 h-4 text-[9px]" : "min-w-[18px] h-[18px] px-1 text-[10px]"
                      )}>
                        {agentNewCount > 99 ? '99+' : agentNewCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* User Section — shrink-0 ensures it's never clipped on mobile */}
      <div className="shrink-0 p-3 border-t border-sidebar-border">
        {/* User info row */}
        <div className={cn(
          "flex items-center gap-3 p-3 rounded-xl sidebar-primary mb-3",
          collapsed && "justify-center"
        )}>
          <div className="w-10 h-10 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center shrink-0">
            <UserCircle className="w-6 h-6 text-white" />
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">{user.name}</p>
              <p className="text-xs text-white/80 capitalize">{user.role}</p>
            </div>
          )}
        </div>

        {/* Action icons row — collapse · settings · logout */}
        <div className={cn(
          "flex items-center mt-1",
          collapsed ? "flex-col gap-1" : "justify-around"
        )}>
          {/* Collapse toggle — desktop only */}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden lg:flex nav-link flex-1 justify-center"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRightIcon className="w-5 h-5" color="#d4d4d8" /> : <ChevronLeftIcon className="w-5 h-5" color="#d4d4d8" />}
          </button>

          {/* Settings */}
          <Link
            to={`${basePath}/settings`}
            onClick={handleNavClick}
            className={cn(
              "nav-link justify-center",
              collapsed ? "w-full" : "flex-1",
              location.pathname === `${basePath}/settings` && "nav-link-active"
            )}
            aria-label="Settings"
          >
            <SettingsIcon className="w-6 h-6" color="#d4d4d8" />
          </Link>

          {/* Logout */}
          <button
            onClick={handleLogout}
            className={cn("nav-link justify-center", collapsed ? "w-full" : "flex-1")}
            aria-label="Logout"
          >
            <LogoutIcon className="w-6 h-6" color="#d4d4d8" />
          </button>
        </div>
      </div>
    </aside>
  );
}
