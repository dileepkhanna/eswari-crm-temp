"""
Services an agent can tag a record with, per company.

This is the single source of truth: the API sends it to the form, bulk upload
reads from it, and lead creation maps from it. Every company also accepts a
free-text custom service (key 'custom' plus the text in `custom_service`).
"""
from functools import lru_cache

ESWARI_CODES = {'ESWARI', 'ESWARI_GROUP'}
ASE_CODES = {'ASE', 'ASE_TECH'}
CAPITAL_CODES = {'ESWARI_CAP'}
TARGET_CODES = ESWARI_CODES | ASE_CODES | CAPITAL_CODES

CUSTOM_KEY = 'custom'
CUSTOM_LABEL = 'Custom / Other'
CUSTOM_MAX_LENGTH = 200

CAPITAL_SERVICES = [
    ('personal_loan', 'Personal Loan'),
    ('business_loan', 'Business Loan'),
    ('home_loan', 'Home Loan'),
    ('vehicle_loan', 'Vehicle Loan'),
    ('education_loan', 'Education Loan'),
    ('gold_loan', 'Gold Loan'),
    ('mortgage_loan', 'Mortgage Loan'),
    ('property_loan', 'Property Loan'),
    ('gst', 'GST Service'),
    ('msme', 'MSME / Udyam Registration'),
    ('itr', 'Income Tax Filing'),
    ('company_registration', 'Company Registration'),
    ('trademark', 'Trademark Registration'),
    ('accounting', 'Accounting Services'),
]


class ServiceError(ValueError):
    """Raised when the services sent for a record are not valid for its company."""


def services_for_code(company_code):
    """List of (value, label) choices for a company code, without the custom option."""
    if company_code in ASE_CODES:
        from ase_customers.models import ASECustomer
        return [(k, l) for k, l in ASECustomer.SERVICE_CHOICES if k != CUSTOM_KEY]
    if company_code in CAPITAL_CODES:
        return list(CAPITAL_SERVICES)
    from leads.models import Lead
    return list(Lead.REQUIREMENT_TYPE_CHOICES)


def services_for_company(company):
    return [{'value': v, 'label': l} for v, l in services_for_code(company.code)]


@lru_cache(maxsize=8)
def _label_map(company_code):
    return dict(services_for_code(company_code))


def display_labels(company_code, keys, custom_text):
    """Readable names for stored keys, with the custom text in place of 'custom'."""
    labels = _label_map(company_code)
    out = []
    for k in keys or []:
        if k == CUSTOM_KEY:
            out.append(custom_text or CUSTOM_LABEL)
        else:
            out.append(labels.get(k, k))
    return out


def clean_services(company, services, custom_service):
    """
    Validate and normalise (services, custom_service) for a company.
    Returns (list_of_keys, custom_text). Raises ServiceError with a user-facing message.
    """
    if services is None:
        services = []
    if isinstance(services, str):
        services = [services]
    if not isinstance(services, (list, tuple)):
        raise ServiceError('Services must be a list.')

    allowed = {v for v, _ in services_for_code(company.code)} | {CUSTOM_KEY}
    cleaned = []
    for raw in services:
        key = str(raw).strip()
        if not key:
            continue
        if key not in allowed:
            raise ServiceError(f'"{key}" is not a service for {company.name}.')
        if key not in cleaned:
            cleaned.append(key)

    custom = str(custom_service or '').strip()
    if len(custom) > CUSTOM_MAX_LENGTH:
        raise ServiceError(f'Custom service must be {CUSTOM_MAX_LENGTH} characters or fewer.')
    if custom and CUSTOM_KEY not in cleaned:
        cleaned.append(CUSTOM_KEY)
    if CUSTOM_KEY in cleaned and not custom:
        raise ServiceError('Describe the custom service, or untick "Custom / Other".')
    if not custom and CUSTOM_KEY in cleaned:
        cleaned.remove(CUSTOM_KEY)
    return cleaned, custom


def parse_service_tokens(company, text):
    """
    Turn a spreadsheet cell like "SEO, Web Design, Mobile app" into (keys, custom_text).
    Names are matched against keys and labels (case-insensitive); anything else becomes the custom service.
    """
    import re
    lookup = {}
    for value, label in services_for_code(company.code):
        lookup[value.lower()] = value
        lookup[label.lower()] = value
    keys, unknown = [], []
    for token in re.split(r'[,;|\n]+', str(text or '')):
        token = token.strip()
        if not token:
            continue
        key = lookup.get(token.lower())
        if key:
            if key not in keys:
                keys.append(key)
        else:
            unknown.append(token)
    return keys, ', '.join(unknown)[:CUSTOM_MAX_LENGTH]
