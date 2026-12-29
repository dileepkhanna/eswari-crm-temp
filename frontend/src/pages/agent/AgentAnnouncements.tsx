import StaffAnnouncements from '@/pages/staff/StaffAnnouncements';

/**
 * Announcements for agents. Same list, search and filters as the staff page.
 * The backend only returns announcements an admin addressed to agents.
 */
export default function AgentAnnouncements() {
  return <StaffAnnouncements subtitle="Updates from the admin for agents" />;
}
