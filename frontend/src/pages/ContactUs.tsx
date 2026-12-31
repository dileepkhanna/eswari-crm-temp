import { Link } from 'react-router-dom';
import { Building2, Mail, Phone } from 'lucide-react';
import PublicPageLayout from '@/components/public/PublicPageLayout';
import { CONTACT } from '@/lib/contactInfo';

export default function ContactUs() {
  return (
    <PublicPageLayout title="Contact Us">
      <div className="space-y-8">
        <header className="space-y-2">
          <h1 className="text-3xl md:text-4xl font-bold">Contact Us</h1>
          <p className="text-muted-foreground leading-relaxed">
            Questions about your account, the CRM, or your personal information? Call or write to us and we will get back to you.
          </p>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          <a
            href={`tel:${CONTACT.phoneHref}`}
            className="group rounded-2xl border bg-card p-6 space-y-3 transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="inline-flex w-11 h-11 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Phone className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-semibold">Call us</h2>
              <p className="text-lg text-primary group-hover:underline">{CONTACT.phoneDisplay}</p>
            </div>
          </a>

          <a
            href={`mailto:${CONTACT.email}`}
            className="group rounded-2xl border bg-card p-6 space-y-3 transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="inline-flex w-11 h-11 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Mail className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-semibold">Email us</h2>
              <p className="text-lg text-primary group-hover:underline break-all">{CONTACT.email}</p>
            </div>
          </a>
        </div>

        <section className="rounded-2xl border bg-card p-6 space-y-3">
          <h2 className="font-semibold flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            Our companies
          </h2>
          <ul className="grid gap-2 sm:grid-cols-3 text-muted-foreground">
            {CONTACT.companies.map((name) => <li key={name}>{name}</li>)}
          </ul>
          <p className="text-sm text-muted-foreground">One contact for all three. Tell us which company your question is about.</p>
        </section>

        <section className="rounded-2xl bg-muted/50 p-6 space-y-2 text-sm text-muted-foreground">
          <h2 className="font-semibold text-foreground">Can't sign in?</h2>
          <p>
            Your User ID and password come from your administrator. If you forgot them, or your account is locked, ask
            your manager or contact us using the details above.
          </p>
          <p>
            See also our <Link to="/privacy-policy" className="text-primary hover:underline">Privacy Policy</Link> and{' '}
            <Link to="/terms-and-conditions" className="text-primary hover:underline">Terms &amp; Conditions</Link>.
          </p>
        </section>
      </div>
    </PublicPageLayout>
  );
}
