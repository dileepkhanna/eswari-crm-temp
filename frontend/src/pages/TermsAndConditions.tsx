import { Link } from 'react-router-dom';
import PublicPageLayout, { PolicySection } from '@/components/public/PublicPageLayout';
import { CONTACT, POLICY_LAST_UPDATED } from '@/lib/contactInfo';

export default function TermsAndConditions() {
  return (
    <PublicPageLayout title="Terms & Conditions">
      <article className="space-y-8">
        <header className="space-y-2">
          <h1 className="text-3xl md:text-4xl font-bold">Terms &amp; Conditions</h1>
          <p className="text-sm text-muted-foreground">Last updated: {POLICY_LAST_UPDATED}</p>
          <p className="text-muted-foreground leading-relaxed">
            These terms apply to everyone who uses the ESWARI CONNECTS CRM, operated by {CONTACT.companies.join(', ')}
            (together, "we", "us"). By signing in or creating an account you accept them. If you do not agree, do not use the CRM.
          </p>
        </header>

        <PolicySection title="1. Who may use the CRM">
          <p>
            The CRM is for our employees, managers, HR, administrators and agents. Accounts are created by an
            administrator or through an invite link we send you. You may not create an account for someone else
            or use an account that is not yours.
          </p>
        </PolicySection>

        <PolicySection title="2. Your account">
          <ul>
            <li>Keep your User ID and password private. Do not share them.</li>
            <li>You are responsible for what is done with your account. Tell us immediately if you suspect misuse.</li>
            <li>Give accurate information when you register and keep it up to date.</li>
            <li>We may disable an account that is inactive, misused or no longer needed.</li>
          </ul>
        </PolicySection>

        <PolicySection title="3. Acceptable use">
          <p>You agree that you will not:</p>
          <ul>
            <li>look at, copy or share data you have no work reason to access;</li>
            <li>use customer, lead or applicant details for anything other than our business;</li>
            <li>enter false, misleading or unlawful information;</li>
            <li>try to get around access limits, test for weaknesses without our written permission, or disturb the service;</li>
            <li>upload malware or content you do not have the right to use;</li>
            <li>copy or resell the CRM or its data.</li>
          </ul>
        </PolicySection>

        <PolicySection title="4. Data you enter, and data agents submit">
          <ul>
            <li>You must have the right to enter any personal information you add, and a lawful reason to share it with us.</li>
            <li>Agents must submit real contacts and must not submit details of people who asked not to be contacted. We may reject, remove or correct submitted data.</li>
            <li>Data in the CRM belongs to the relevant company in our group. It is confidential, and you must not take it with you or use it after you leave.</li>
            <li>Our <Link to="/privacy-policy" className="text-primary hover:underline">Privacy Policy</Link> explains how we handle personal information.</li>
          </ul>
        </PolicySection>

        <PolicySection title="5. Loans, services and records">
          <p>
            Loan, GST, MSME and income tax records in the CRM are our working notes. They are not an offer, approval or
            guarantee. Decisions on any application are made by the bank or authority involved.
          </p>
        </PolicySection>

        <PolicySection title="6. Ownership">
          <p>
            The CRM, its design, software and content belong to us or our licensors. You get a limited, non-transferable
            right to use it for your work with us. Nothing here transfers ownership to you.
          </p>
        </PolicySection>

        <PolicySection title="7. Availability and changes">
          <p>
            We aim to keep the CRM available, but it may be interrupted for maintenance or reasons outside our control.
            We may change, add or remove features at any time. Keep your own copy of any important documents you upload.
          </p>
        </PolicySection>

        <PolicySection title="8. Our responsibility">
          <p>
            The CRM is provided "as is". To the extent the law allows, we are not liable for indirect or consequential
            loss, lost business or lost data arising from use of the CRM, or from misuse of an account by someone who got your password. Nothing here limits liability that cannot be limited by law.
          </p>
        </PolicySection>

        <PolicySection title="9. Ending your access">
          <p>
            Your access ends when you stop working with us, or earlier if you break these terms. We may suspend or end
            access at any time to protect the CRM or our data. Sections that should continue (such as confidentiality and ownership) do so after access ends.
          </p>
        </PolicySection>

        <PolicySection title="10. Governing law">
          <p>
            These terms are governed by the laws of India. Any dispute will be handled by the courts in India that have jurisdiction.
          </p>
        </PolicySection>

        <PolicySection title="11. Changes to these terms">
          <p>
            We may update these terms. The date at the top shows the latest version. Using the CRM after a change means
            you accept the new terms.
          </p>
        </PolicySection>

        <PolicySection title="12. Contact us">
          <p>
            Questions about these terms: <a className="text-primary hover:underline" href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>,{' '}
            <a className="text-primary hover:underline" href={`tel:${CONTACT.phoneHref}`}>{CONTACT.phoneDisplay}</a>, or the{' '}
            <Link to="/contact-us" className="text-primary hover:underline">Contact Us</Link> page.
          </p>
        </PolicySection>
      </article>
    </PublicPageLayout>
  );
}
