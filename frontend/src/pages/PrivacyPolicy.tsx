import { Link } from 'react-router-dom';
import PublicPageLayout, { PolicySection } from '@/components/public/PublicPageLayout';
import { CONTACT, POLICY_LAST_UPDATED } from '@/lib/contactInfo';

export default function PrivacyPolicy() {
  return (
    <PublicPageLayout title="Privacy Policy">
      <article className="space-y-8">
        <header className="space-y-2">
          <h1 className="text-3xl md:text-4xl font-bold">Privacy Policy</h1>
          <p className="text-sm text-muted-foreground">Last updated: {POLICY_LAST_UPDATED}</p>
          <p className="text-muted-foreground leading-relaxed">
            This policy explains what personal information the ESWARI CONNECTS CRM collects, why, how it is protected
            and the choices you have. The CRM is operated by {CONTACT.companies.join(', ')} (together, "we", "us").
            By using the CRM you agree to this policy.
          </p>
        </header>

        <PolicySection title="1. Information we collect">
          <p><strong>Account and staff information.</strong> When an account is created or you register from an invite link:</p>
          <ul>
            <li>name, email address, phone number, address, designation, joining date and the User ID generated for you;</li>
            <li>for employees: bank account details, Aadhaar number, blood group and emergency contacts, which our HR team keeps for employee, safety and legal records.</li>
          </ul>
          <p><strong>Business information you enter or upload.</strong></p>
          <ul>
            <li>leads, customers and call records (name, phone, email, address, notes, call outcome);</li>
            <li>loan and service files for Eswari Capital (applicant details, loan amount, bank, PAN, GSTIN and similar details);</li>
            <li>property and project details for Eswari Group, and tasks, announcements, leave requests and documents.</li>
          </ul>
          <p>
            <strong>Data collected by agents.</strong> Agents add contact details of people they have spoken to. Agents
            must have a lawful reason to share those details with us, and must not submit details of people who asked not to be contacted.
          </p>
          <p><strong>Technical information.</strong> Login activity, an activity log of actions taken in the CRM, and, if you allow notifications, a push-notification token for your browser or phone.</p>
        </PolicySection>

        <PolicySection title="2. How we use it">
          <ul>
            <li>to create and secure accounts, and to show each person only the data their role allows;</li>
            <li>to manage leads, calls, loans, services, tasks and projects, and to assign work to the right employee;</li>
            <li>to run HR processes such as leave, holidays, approvals and employee records;</li>
            <li>to send notifications and announcements inside the CRM and as push notifications;</li>
            <li>to prepare reports, keep records for legal and audit needs, and to prevent misuse and fraud;</li>
            <li>to contact you about your account or about a request you made.</li>
          </ul>
          <p>We do not sell personal information, and we do not use it for advertising.</p>
        </PolicySection>

        <PolicySection title="3. Who can see your information">
          <ul>
            <li><strong>Within the CRM:</strong> access depends on role. Employees see their own and assigned records, managers see their team's, and administrators and HR see what they need to run the business.</li>
            <li><strong>Our service providers:</strong> cloud hosting (Amazon Web Services) and push notifications (Google Firebase), who process data only to provide those services.</li>
            <li><strong>Banks and financial partners:</strong> for loan and service applications, the details needed to process the application, and only for that purpose.</li>
            <li><strong>Authorities:</strong> where the law requires it, or to protect our rights and the safety of others.</li>
          </ul>
        </PolicySection>

        <PolicySection title="4. How we protect it">
          <ul>
            <li>the CRM is served over HTTPS, so data is encrypted while it travels;</li>
            <li>passwords are stored in hashed form, never as plain text;</li>
            <li>role-based access, so people only open the data their work needs;</li>
            <li>servers are hosted in India (Amazon Web Services, Mumbai region) and access is limited to our team.</li>
          </ul>
          <p>No system is completely secure. Keep your password private and tell us straight away if you think your account was misused.</p>
        </PolicySection>

        <PolicySection title="5. How long we keep it">
          <p>
            We keep information for as long as the account or business relationship is active and for the period the law
            requires for accounting, tax and employment records. After that we delete it or remove what identifies you.
          </p>
        </PolicySection>

        <PolicySection title="6. Your choices and rights">
          <p>
            In line with applicable Indian law, including the Digital Personal Data Protection Act, 2023, you can ask us to:
          </p>
          <ul>
            <li>tell you what personal information we hold about you;</li>
            <li>correct information that is wrong or out of date;</li>
            <li>delete your information, unless we must keep it by law;</li>
            <li>stop contacting you, if you are a lead or customer.</li>
          </ul>
          <p>
            Write to <a className="text-primary hover:underline" href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a> or call{' '}
            <a className="text-primary hover:underline" href={`tel:${CONTACT.phoneHref}`}>{CONTACT.phoneDisplay}</a>. We may need to confirm who you are first.
          </p>
        </PolicySection>

        <PolicySection title="7. Browser storage and notifications">
          <p>
            The CRM stores a login token in your browser so you stay signed in, and uses it to remember settings. It does
            not use advertising or tracking cookies. Push notifications are optional: you can turn them off in your browser or phone settings.
          </p>
        </PolicySection>

        <PolicySection title="8. Children">
          <p>The CRM is for business use by adults. We do not knowingly collect information about anyone under 18.</p>
        </PolicySection>

        <PolicySection title="9. Changes to this policy">
          <p>
            We may update this policy. The date at the top shows when it last changed, and for significant changes we
            will tell users inside the CRM.
          </p>
        </PolicySection>

        <PolicySection title="10. Contact us">
          <p>
            Questions about this policy or your information: <a className="text-primary hover:underline" href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>,{' '}
            <a className="text-primary hover:underline" href={`tel:${CONTACT.phoneHref}`}>{CONTACT.phoneDisplay}</a>, or see our{' '}
            <Link to="/contact-us" className="text-primary hover:underline">Contact Us</Link> page.
            You may also read our <Link to="/terms-and-conditions" className="text-primary hover:underline">Terms &amp; Conditions</Link>.
          </p>
        </PolicySection>
      </article>
    </PublicPageLayout>
  );
}
