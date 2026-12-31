import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail, Phone } from 'lucide-react';
import { useAppSettings } from '@/contexts/AppSettingsContext';
import { CONTACT } from '@/lib/contactInfo';

const LINKS = [
  { to: '/privacy-policy', label: 'Privacy Policy' },
  { to: '/terms-and-conditions', label: 'Terms & Conditions' },
  { to: '/contact-us', label: 'Contact Us' },
];

/** Page shell for the public pages (privacy policy, terms, contact): header, content, footer. No login needed. */
export default function PublicPageLayout({ title, children }: { title: string; children: ReactNode }) {
  const { settings } = useAppSettings();
  const appName = settings?.app_name || 'ESWARI CONNECTS';
  const scrollRef = useRef<HTMLDivElement>(null);

  // Opening another page from the footer should start at the top, not where the last one ended
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [title]);

  // The app settings provider sets the tab title to the app name each time it loads, which would
  // replace ours. Setting ours in a timeout runs it after the provider's own update.
  useEffect(() => {
    const previous = document.title;
    const timer = window.setTimeout(() => { document.title = `${title} | ${appName}`; }, 0);
    return () => { window.clearTimeout(timer); document.title = previous; };
  }, [title, appName, settings]);

  // The app locks html, body and #root from scrolling (see responsive.css), so each page supplies its
  // own scroll container. The inner min-h-full column keeps the footer at the bottom on short pages.
  return (
    <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-background text-foreground [-webkit-overflow-scrolling:touch]">
    <div className="min-h-full flex flex-col">
      <header className="border-b bg-card">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <Link to="/login" className="flex items-center gap-3 min-w-0">
            {settings?.logo_url && <img src={settings.logo_url} alt="" className="w-9 h-9 object-contain shrink-0" />}
            <span className="font-bold text-lg truncate">{appName}</span>
          </Link>
          <Link to="/login" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline shrink-0">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to login</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8 md:py-12">
        {children}
      </main>

      <footer className="border-t bg-card">
        <div className="max-w-4xl mx-auto px-4 py-6 space-y-4 text-sm text-muted-foreground">
          <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Legal and contact">
            {LINKS.map((l) => (
              <Link key={l.to} to={l.to} className="hover:text-foreground hover:underline">{l.label}</Link>
            ))}
          </nav>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <a href={`mailto:${CONTACT.email}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
              <Mail className="w-4 h-4" />{CONTACT.email}
            </a>
            <a href={`tel:${CONTACT.phoneHref}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
              <Phone className="w-4 h-4" />{CONTACT.phoneDisplay}
            </a>
          </div>
          <p>&copy; {new Date().getFullYear()} {CONTACT.companies.join(', ')}. All rights reserved.</p>
        </div>
      </footer>
    </div>
    </div>
  );
}

/** Heading + paragraphs / lists for the policy pages. */
export function PolicySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="space-y-3 text-muted-foreground leading-relaxed [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-1.5 [&_strong]:text-foreground">
        {children}
      </div>
    </section>
  );
}
