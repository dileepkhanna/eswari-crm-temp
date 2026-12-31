"""
Agent Data API

Agents (role='agent') submit contact data for ASE Technologies, Eswari Group or
Eswari Capital. Admins review the data and assign each record to an employee of
the target company. Assigning creates a lead in that company's lead table with
the employee as `assigned_to`, so it shows up in the employee's Leads section.
"""
import csv
import io
import logging
import re
from datetime import datetime

from django.contrib.auth import get_user_model
from django.core.paginator import Paginator
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from accounts.models import Company

from .catalog import (
    ASE_CODES, CAPITAL_CODES, CUSTOM_KEY, CUSTOM_LABEL, ESWARI_CODES, TARGET_CODES,
    ServiceError, clean_services, display_labels, parse_service_tokens, services_for_company,
    services_for_code,
)
from .models import AgentData
from .progress import STAGE_ORDER, build_progress
from .schema import (
    agents_schema, assign_schema, bulk_delete_schema, bulk_upload_schema, companies_schema,
    employees_schema, entries_create_schema, entries_list_schema, entry_delete_schema, entry_update_schema,
    reject_schema, stats_schema, template_schema,
)

logger = logging.getLogger(__name__)
User = get_user_model()

ASSIGNABLE_ROLES = ['employee', 'manager', 'team_lead']
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_UPLOAD_ROWS = 5000
MAX_ASSIGN_PER_REQUEST = 2000


# ───────────────────────────── helpers ─────────────────────────────

def _forbidden(message='You do not have permission to do this.'):
    return Response({'error': message}, status=status.HTTP_403_FORBIDDEN)


def _bad(message, **extra):
    return Response({'error': message, **extra}, status=status.HTTP_400_BAD_REQUEST)


def normalize_phone(raw):
    """Return the phone as 10-15 digits (country code 91 / leading 0 removed) or '' if invalid."""
    s = str(raw if raw is not None else '').strip()
    if s.endswith('.0'):  # numbers coming from Excel
        s = s[:-2]
    digits = re.sub(r'\D', '', s)
    if len(digits) == 12 and digits.startswith('91'):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith('0'):
        digits = digits[1:]
    return digits if 10 <= len(digits) <= 15 else ''


def get_target_company(company_id):
    """Return the active company with this id if agents may submit data for it, else None."""
    try:
        company = Company.objects.get(pk=company_id, is_active=True)
    except (Company.DoesNotExist, ValueError, TypeError):
        return None
    return company if company.code in TARGET_CODES else None


def _chunks(items, size=500):
    items = list(items)
    for i in range(0, len(items), size):
        yield items[i:i + size]


def _lead_model_for(company):
    """Return the lead model used by this company."""
    if company.code in ASE_CODES:
        from ase_leads.models import ASELead
        return ASELead
    if company.code in CAPITAL_CODES:
        from capital.models import CapitalLead
        return CapitalLead
    from leads.models import Lead
    return Lead


def lead_exists(company, phone):
    return _lead_model_for(company).objects.filter(company=company, phone=phone).exists()


def existing_lead_phones(company, phones):
    """Subset of `phones` that already exist as leads in this company."""
    model = _lead_model_for(company)
    found = set()
    for chunk in _chunks(phones):
        found.update(model.objects.filter(company=company, phone__in=chunk).values_list('phone', flat=True))
    return found


def _progress_counts(qs):
    """How many of these records are at each stage (waiting, lead, task, done, ...)."""
    counts = {stage: 0 for stage in STAGE_ORDER}
    for p in build_progress(qs).values():
        counts[p['stage']] = counts.get(p['stage'], 0) + 1
    return counts


def serialize_entry(e, progress=None):
    if progress is None:
        progress = build_progress([e])[e.id]
    return {
        'progress': progress,
        'id': e.id,
        'name': e.name,
        'phone': e.phone,
        'email': e.email,
        'location': e.location,
        'notes': e.notes,
        'status': e.status,
        'reject_reason': e.reject_reason,
        'company_id': e.target_company_id,
        'company_name': e.target_company.name,
        'company_code': e.target_company.code,
        'created_by_id': e.created_by_id,
        'created_by_name': e.created_by_name,
        'assigned_to_id': e.assigned_to_id,
        'assigned_to_name': e.assigned_to_name,
        'assigned_by_name': AgentData._full_name(e.assigned_by),
        'assigned_at': e.assigned_at.isoformat() if e.assigned_at else None,
        'lead_type': e.lead_type,
        'lead_id': e.lead_id,
        'services': e.services or [],
        'custom_service': e.custom_service,
        'services_display': display_labels(e.target_company.code, e.services, e.custom_service),
        'created_at': e.created_at.isoformat(),
    }


def scoped_queryset(user):
    """Agents see their own entries, admins see everything, everyone else sees nothing."""
    base = AgentData.objects.select_related('target_company', 'created_by', 'assigned_to', 'assigned_by')
    if user.role == 'admin':
        return base
    if user.role == 'agent':
        return base.filter(created_by=user)
    return None


def _parse_date(value):
    try:
        return datetime.strptime(str(value).strip(), '%Y-%m-%d').date()
    except (ValueError, TypeError):
        return None


SERVICE_KEY_RE = re.compile(r'^[a-z0-9_]{1,50}$')
STAGE_FILTERS = {'waiting', 'lead', 'task', 'done', 'closed', 'rejected', 'removed'}


def _search_digits(search):
    """Phone part of a search: '+91 98765-43210' -> '9876543210' (None if it is not a phone search)."""
    digits = re.sub(r'\D', '', search)
    if len(digits) < 3 or len(digits) < len(re.sub(r'[\s+\-()]', '', search)):
        return None  # mixed text and digits: treat as a normal text search
    if len(digits) == 12 and digits.startswith('91'):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith('0'):
        digits = digits[1:]
    return digits


def apply_filters(qs, params, include_status=True):
    """Apply the shared list filters (search, company, service, agent, assignee, dates, status)."""
    search = str(params.get('search', '') or '').strip()
    if search:
        cond = Q(name__icontains=search) | Q(phone__icontains=search) | Q(location__icontains=search)
        digits = _search_digits(search)
        if digits:
            cond |= Q(phone__icontains=digits)
        qs = qs.filter(cond)

    # services is a JSON list like ["seo", "custom"]; matching the quoted key finds exact items only.
    # (JSON "contains" is not available on SQLite, icontains on the JSON text works on SQLite and MariaDB.)
    service = str(params.get('service', '') or '').strip()
    if SERVICE_KEY_RE.match(service):
        qs = qs.filter(services__icontains=f'"{service}"')

    company = str(params.get('company', '') or '').strip()
    if company.isdigit():
        qs = qs.filter(target_company_id=int(company))

    created_by = str(params.get('created_by', '') or '').strip()
    if created_by.isdigit():
        qs = qs.filter(created_by_id=int(created_by))

    assigned_to = str(params.get('assigned_to', '') or '').strip()
    if assigned_to.isdigit():
        qs = qs.filter(assigned_to_id=int(assigned_to))

    date_from = _parse_date(params.get('date_from'))
    date_to = _parse_date(params.get('date_to'))
    if date_from and date_to and date_from > date_to:
        date_from, date_to = date_to, date_from  # picked in reverse order
    # created_at__date uses the project time zone (Asia/Kolkata), so "today" is the local day
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)

    if include_status:
        status_filter = str(params.get('status', '') or '').strip()
        if status_filter in dict(AgentData.STATUS_CHOICES):
            qs = qs.filter(status=status_filter)
    return qs


def _int(value, default, minimum=1, maximum=None):
    try:
        n = int(value)
    except (TypeError, ValueError):
        return default
    n = max(n, minimum)
    return min(n, maximum) if maximum else n


# ───────────────────────────── companies ─────────────────────────────

@companies_schema
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def target_companies(request):
    """Companies agents can submit data for."""
    if request.user.role not in ('agent', 'admin'):
        return _forbidden()
    companies = Company.objects.filter(is_active=True, code__in=TARGET_CODES).order_by('name')
    return Response([
        {'id': c.id, 'name': c.name, 'code': c.code, 'services': services_for_company(c)}
        for c in companies
    ])


# ───────────────────────────── list / create ─────────────────────────────

@entries_list_schema
@entries_create_schema
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def entries(request):
    user = request.user

    if request.method == 'GET':
        qs = scoped_queryset(user)
        if qs is None:
            return _forbidden()
        qs = apply_filters(qs, request.query_params, include_status=False).order_by('-created_at', '-id')

        # Stages after assignment (lead / task / done / ...) live in the lead tables, so the
        # assigned records matching the other filters are evaluated once here. That serves
        # both the stage counts for the tabs and the stage filter itself.
        assigned_rows = list(qs.filter(status='assigned'))
        assigned_progress = build_progress(assigned_rows)

        counts = {stage: 0 for stage in STAGE_ORDER}
        counts['waiting'] = qs.filter(status='new').count()
        counts['rejected'] = qs.filter(status='rejected').count()
        for p in assigned_progress.values():
            counts[p['stage']] += 1
        counts['all'] = counts['waiting'] + counts['rejected'] + len(assigned_rows)
        # older names, kept for any client still using the status tabs
        counts['new'], counts['assigned'] = counts['waiting'], len(assigned_rows)

        page_size = _int(request.query_params.get('page_size'), 50, maximum=200)
        page_number = _int(request.query_params.get('page'), 1)

        stage = str(request.query_params.get('stage', '') or '').strip()
        status_filter = str(request.query_params.get('status', '') or '').strip()
        if stage == 'waiting' or (not stage and status_filter == 'new'):
            source = qs.filter(status='new')
        elif stage == 'rejected' or (not stage and status_filter == 'rejected'):
            source = qs.filter(status='rejected')
        elif stage in STAGE_FILTERS:  # lead / task / done / closed / removed
            source = [r for r in assigned_rows if assigned_progress[r.id]['stage'] == stage]
        elif status_filter == 'assigned':
            source = assigned_rows
        else:
            source = qs

        paginator = Paginator(source, page_size)
        page = paginator.get_page(page_number)
        rows = list(page.object_list)
        progress = {**build_progress([r for r in rows if r.id not in assigned_progress]), **assigned_progress}
        return Response({
            'results': [serialize_entry(e, progress[e.id]) for e in rows],
            'count': paginator.count,
            'page': page.number,
            'total_pages': paginator.num_pages,
            'counts': counts,
        })

    # POST: an agent submits one record
    if user.role != 'agent':
        return _forbidden('Only agents can submit data.')

    name = str(request.data.get('name', '') or '').strip()
    phone = normalize_phone(request.data.get('phone'))
    email = str(request.data.get('email', '') or '').strip()
    location = str(request.data.get('location', '') or '').strip()
    notes = str(request.data.get('notes', '') or '').strip()
    company = get_target_company(request.data.get('company'))

    if company is None:
        return _bad('Please choose a valid company.')
    if not name:
        return _bad('Name is required.')
    if len(name) > 100:
        return _bad('Name must be 100 characters or fewer.')
    if not phone:
        return _bad('Enter a valid phone number (10 digits).')
    if email:
        try:
            validate_email(email)
        except ValidationError:
            return _bad('Enter a valid email address.')
    if len(location) > 255:
        return _bad('Location must be 255 characters or fewer.')
    try:
        services, custom_service = clean_services(
            company, request.data.get('services'), request.data.get('custom_service'))
    except ServiceError as exc:
        return _bad(str(exc))

    existing = AgentData.objects.filter(phone=phone, target_company=company).select_related('created_by').first()
    if existing:
        who = 'you' if existing.created_by_id == user.id else f'"{existing.created_by_name or "another agent"}"'
        return _bad(f'The number {phone} was already submitted for {company.name} by {who}.')
    if lead_exists(company, phone):
        return _bad(f'The number {phone} already exists in {company.name}.')

    entry = AgentData.objects.create(
        name=name, phone=phone, email=email, location=location, notes=notes,
        target_company=company, created_by=user,
        services=services, custom_service=custom_service,
    )
    _notify_admins_new_data(user, company, 1)
    return Response(serialize_entry(entry), status=status.HTTP_201_CREATED)


# ───────────────────────────── detail ─────────────────────────────

@entry_update_schema
@entry_delete_schema
@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def entry_detail(request, pk):
    user = request.user
    qs = scoped_queryset(user)
    if qs is None:
        return _forbidden()
    try:
        entry = qs.get(pk=pk)
    except AgentData.DoesNotExist:
        return Response({'error': 'Record not found.'}, status=status.HTTP_404_NOT_FOUND)

    # Agents can only change records the admin has not touched yet
    if user.role == 'agent' and entry.status != 'new':
        return _forbidden('This record has already been processed and can no longer be changed.')

    if request.method == 'DELETE':
        entry.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    if entry.status == 'assigned':
        return _bad('An assigned record cannot be edited.')

    data = request.data
    if 'name' in data:
        name = str(data.get('name') or '').strip()
        if not name or len(name) > 100:
            return _bad('Name is required (100 characters or fewer).')
        entry.name = name
    if 'phone' in data:
        phone = normalize_phone(data.get('phone'))
        if not phone:
            return _bad('Enter a valid phone number (10 digits).')
        if phone != entry.phone:
            if AgentData.objects.filter(phone=phone, target_company=entry.target_company).exclude(pk=entry.pk).exists():
                return _bad(f'The number {phone} was already submitted for {entry.target_company.name}.')
            if lead_exists(entry.target_company, phone):
                return _bad(f'The number {phone} already exists in {entry.target_company.name}.')
        entry.phone = phone
    if 'email' in data:
        email = str(data.get('email') or '').strip()
        if email:
            try:
                validate_email(email)
            except ValidationError:
                return _bad('Enter a valid email address.')
        entry.email = email
    if 'location' in data:
        location = str(data.get('location') or '').strip()
        if len(location) > 255:
            return _bad('Location must be 255 characters or fewer.')
        entry.location = location
    if 'notes' in data:
        entry.notes = str(data.get('notes') or '').strip()
    if 'services' in data or 'custom_service' in data:
        try:
            entry.services, entry.custom_service = clean_services(
                entry.target_company,
                data.get('services', entry.services),
                data.get('custom_service', entry.custom_service),
            )
        except ServiceError as exc:
            return _bad(str(exc))
    entry.save()
    return Response(serialize_entry(entry))


# ───────────────────────────── stats ─────────────────────────────

@stats_schema
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def stats(request):
    """Counts for the dashboard (agent: own data, admin: everything)."""
    qs = scoped_queryset(request.user)
    if qs is None:
        return _forbidden()

    by_status = {s: 0 for s, _ in AgentData.STATUS_CHOICES}
    for row in qs.values('status').annotate(n=Count('id')):
        by_status[row['status']] = row['n']

    today = timezone.localdate()
    by_company = []
    for c in Company.objects.filter(is_active=True, code__in=TARGET_CODES).order_by('name'):
        cq = qs.filter(target_company=c)
        by_company.append({
            'company_id': c.id,
            'company_name': c.name,
            'company_code': c.code,
            'total': cq.count(),
            'new': cq.filter(status='new').count(),
            'assigned': cq.filter(status='assigned').count(),
            'rejected': cq.filter(status='rejected').count(),
        })
    return Response({
        'total': sum(by_status.values()),
        'new': by_status['new'],
        'assigned': by_status['assigned'],
        'rejected': by_status['rejected'],
        'today': qs.filter(created_at__date=today).count(),
        # Agents also get what happened after assignment. Skipped for admins: their
        # stats are polled for the sidebar badge and would cover every record.
        'progress': _progress_counts(qs) if request.user.role == 'agent' else None,
        'by_company': by_company,
    })


# ───────────────────────────── bulk upload ─────────────────────────────

@bulk_upload_schema
@api_view(['POST'])
@permission_classes([IsAuthenticated])
@parser_classes([MultiPartParser, FormParser])
def bulk_upload(request):
    """
    Upload an .xlsx or .csv file. Columns: name, phone (required), location, notes, email.
    The company is chosen in the form, so one file holds data for one company.
    """
    user = request.user
    if user.role != 'agent':
        return _forbidden('Only agents can upload data.')

    company = get_target_company(request.data.get('company'))
    if company is None:
        return _bad('Please choose a valid company.')

    file = request.FILES.get('file')
    if not file:
        return _bad('No file uploaded.')
    if file.size > MAX_UPLOAD_BYTES:
        return _bad('File is too large (maximum 5 MB).')

    filename = file.name.lower()
    try:
        if filename.endswith('.xlsx'):
            import openpyxl
            wb = openpyxl.load_workbook(file, read_only=True, data_only=True)
            rows = [list(r) for r in wb.active.iter_rows(values_only=True)]
        elif filename.endswith('.csv'):
            content = file.read().decode('utf-8-sig')
            rows = list(csv.reader(io.StringIO(content)))
        else:
            return _bad('Unsupported file type. Upload a .xlsx or .csv file.')
    except Exception as exc:  # unreadable or corrupt file
        logger.warning('Agent bulk upload parse error: %s', exc)
        return _bad('Could not read the file. Check that it is a valid .xlsx or .csv file.')

    if not rows:
        return _bad('The file is empty.')

    headers = [str(h or '').strip().lower() for h in rows[0]]
    data_rows = rows[1:]
    if len(data_rows) > MAX_UPLOAD_ROWS:
        return _bad(f'Too many rows. Upload at most {MAX_UPLOAD_ROWS} rows at a time.')

    def find(*aliases):
        for i, h in enumerate(headers):
            if h in aliases:
                return i
        return None

    name_col = find('name', 'contact_person', 'contact name', 'full name')
    phone_col = find('phone', 'phone_number', 'phone number', 'mobile', 'contact number', 'mobile number')
    location_col = find('location', 'city', 'address', 'area')
    notes_col = find('notes', 'note', 'remarks', 'description')
    email_col = find('email', 'email id', 'e-mail')
    services_col = find('services', 'service', 'interested in', 'interest', 'interests')
    if name_col is None or phone_col is None:
        return _bad('Could not find the "name" and "phone" columns. Use the template: name, phone, location, notes, email.')

    def cell(row, col):
        if col is None or col >= len(row) or row[col] is None:
            return ''
        return str(row[col]).strip()

    errors = []
    parsed = []  # (row_number, name, phone, email, location, notes, services, custom_service)
    seen_in_file = set()
    duplicates = 0
    invalid = 0

    for row_num, row in enumerate(data_rows, start=2):
        if not row or all(c is None or str(c).strip() == '' for c in row):
            continue
        name = cell(row, name_col)
        phone = normalize_phone(cell(row, phone_col))
        email = cell(row, email_col)
        location = cell(row, location_col)
        notes = cell(row, notes_col)

        if not name or not phone:
            invalid += 1
            errors.append(f'Row {row_num}: name and a valid 10-digit phone are required')
            continue
        if len(name) > 100:
            name = name[:100]
        if email:
            try:
                validate_email(email)
            except ValidationError:
                email = ''  # keep the record, drop the bad email
        if phone in seen_in_file:
            duplicates += 1
            errors.append(f'Row {row_num}: {phone} is repeated in this file')
            continue
        seen_in_file.add(phone)
        # Names in the services cell are matched to this company's services; anything else is custom
        services, custom_service = parse_service_tokens(company, cell(row, services_col))
        if custom_service and CUSTOM_KEY not in services:
            services.append(CUSTOM_KEY)
        parsed.append((row_num, name, phone, email, location[:255], notes, services, custom_service))

    phones = [p[2] for p in parsed]
    already_submitted = set()
    for chunk in _chunks(phones):
        already_submitted.update(
            AgentData.objects.filter(target_company=company, phone__in=chunk).values_list('phone', flat=True)
        )
    already_leads = existing_lead_phones(company, phones)

    to_create = []
    for row_num, name, phone, email, location, notes, services, custom_service in parsed:
        if phone in already_submitted:
            duplicates += 1
            errors.append(f'Row {row_num}: {phone} was already submitted for {company.name}')
        elif phone in already_leads:
            duplicates += 1
            errors.append(f'Row {row_num}: {phone} already exists in {company.name}')
        else:
            to_create.append(AgentData(
                name=name, phone=phone, email=email, location=location, notes=notes,
                target_company=company, created_by=user,
                services=services, custom_service=custom_service,
            ))

    if to_create:
        AgentData.objects.bulk_create(to_create, batch_size=200)
        _notify_admins_new_data(user, company, len(to_create))

    return Response({
        'message': f'Upload complete. {len(to_create)} records added.',
        'created': len(to_create),
        'duplicates': duplicates,
        'invalid': invalid,
        'errors': errors[:50],
        'total_rows': len(data_rows),
    }, status=status.HTTP_201_CREATED)


@template_schema
@api_view(['GET'])
@permission_classes([AllowAny])
def download_template(request):
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Agent Data'
    ws.append(['name', 'phone', 'location', 'notes', 'email', 'services'])
    ws.append(['John Doe', '9876543210', 'Hyderabad', 'Interested in a 2 BHK', 'john@example.com', 'Villa, Apartment'])
    ws.append(['Jane Smith', '8765432109', 'Vijayawada', '', '', ''])
    for r in range(2, 202):  # keep phone numbers as text so leading zeros survive
        ws.cell(row=r, column=2).number_format = '@'
    for col, width in zip('ABCDEF', (25, 18, 22, 35, 28, 40)):
        ws.column_dimensions[col].width = width

    # Second sheet: which service names are accepted for each company
    guide = wb.create_sheet('Services by company')
    guide.append(['Company', 'Service name to use in the "services" column'])
    for code, label in (('ESWARI', 'Eswari Group'), ('ASE', 'ASE Technologies'), ('ESWARI_CAP', 'Eswari Capital')):
        for _, service_label in services_for_code(code):
            guide.append([label, service_label])
    guide.append(['All companies', 'Any other text in the services column is saved as a custom service'])
    guide.column_dimensions['A'].width = 20
    guide.column_dimensions['B'].width = 70
    out = io.BytesIO()
    wb.save(out)
    response = HttpResponse(
        out.getvalue(),
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    response['Content-Disposition'] = 'attachment; filename="agent_data_template.xlsx"'
    return response


# ───────────────────────────── admin: employees / reject / delete ─────────────────────────────

@employees_schema
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def assignable_employees(request):
    """Employees of a company that agent data can be assigned to (admin only)."""
    if request.user.role != 'admin':
        return _forbidden()
    company = get_target_company(request.query_params.get('company'))
    if company is None:
        return _bad('Please choose a valid company.')
    users = User.objects.filter(is_active=True, pending_approval=False, company=company, role__in=ASSIGNABLE_ROLES)
    result = []
    for u in users.order_by('first_name', 'username'):
        name = f"{u.first_name} {u.last_name}".strip() or u.username
        role_label = u.role.replace('_', ' ').title()
        result.append({'id': u.id, 'name': name, 'role': u.role, 'label': f'{name} ({role_label})'})
    return Response(result)


@agents_schema
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def agents_list(request):
    """Active agents, for the admin's filter dropdown."""
    if request.user.role != 'admin':
        return _forbidden()
    result = []
    for u in User.objects.filter(role='agent', is_active=True).order_by('first_name', 'username'):
        result.append({'id': u.id, 'name': f"{u.first_name} {u.last_name}".strip() or u.username})
    return Response(result)


@reject_schema
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def reject(request):
    if request.user.role != 'admin':
        return _forbidden()
    ids = request.data.get('ids') or []
    if not isinstance(ids, list) or not ids:
        return _bad('ids is required (list of record IDs).')
    reason = str(request.data.get('reason', '') or '').strip()
    updated = AgentData.objects.filter(id__in=ids, status='new').update(
        status='rejected', reject_reason=reason, updated_at=timezone.now(),
    )
    return Response({'message': f'{updated} records rejected.', 'updated': updated})


@bulk_delete_schema
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def bulk_delete(request):
    if request.user.role != 'admin':
        return _forbidden()
    ids = request.data.get('ids') or []
    if not isinstance(ids, list) or not ids:
        return _bad('ids is required (list of record IDs).')
    deleted, _ = AgentData.objects.filter(id__in=ids).delete()
    return Response({'message': f'{deleted} records deleted.', 'deleted': deleted})


# ───────────────────────────── admin: assign ─────────────────────────────

class _SkipRecord(Exception):
    """Raised when a record cannot be turned into a lead."""


def _create_lead(entry, assignee, admin_user):
    """Create the lead in the target company's table and return (lead_type, lead_id)."""
    company = entry.target_company
    agent_name = entry.created_by_name or 'an agent'
    desc_parts = [f'Collected by agent {agent_name}.']
    if entry.location:
        desc_parts.append(f'Location: {entry.location}.')
    interests = display_labels(company.code, entry.services, entry.custom_service)
    if interests:
        desc_parts.append(f'Interested in: {", ".join(interests)}.')
    if entry.notes:
        desc_parts.append(entry.notes)
    description = ' '.join(desc_parts)

    if lead_exists(company, entry.phone):
        raise _SkipRecord(f'{entry.phone} already exists as a lead in {company.name}')

    # created_by is the admin who assigned it: the lead tables delete leads when
    # their creator is deleted, so the agent account must not be the creator.
    if company.code in ASE_CODES:
        from ase_leads.models import ASELead
        lead = ASELead.objects.create(
            company_name=entry.name[:255], contact_person=entry.name[:255], phone=entry.phone,
            email=entry.email or '', industry='other', lead_source='agent', status='new',
            # ASE leads have real fields for services; 'custom' pairs with custom_services
            service_interests=list(entry.services or []), custom_services=entry.custom_service or None,
            notes=description, company=company, assigned_to=assignee, created_by=admin_user,
        )
        return 'ase_lead', lead.id
    if company.code in CAPITAL_CODES:
        from capital.models import CapitalLead
        lead = CapitalLead.objects.create(
            name=entry.name[:100], phone=entry.phone, email=entry.email or '', address=entry.location,
            description=description, status='new', source='agent',
            company=company, assigned_to=assignee, created_by=admin_user,
        )
        return 'capital_lead', lead.id
    from leads.models import Lead
    extra = {}
    # Lead.requirement_type holds one property type; the first one chosen is used,
    # and every choice (including a custom one) is listed in the description above.
    property_types = [k for k in (entry.services or []) if k != CUSTOM_KEY]
    if property_types:
        extra['requirement_type'] = property_types[0]
    lead = Lead.objects.create(
        name=entry.name[:100], phone=entry.phone, email=entry.email or '', address=entry.location,
        preferred_location=entry.location[:200], status='new', source='agent',
        description=description, company=company, assigned_to=assignee, created_by=admin_user,
        **extra,
    )
    return 'eswari_lead', lead.id


@assign_schema
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def assign(request):
    """
    Assign agent data to an employee and create the leads.

    Body:
      assigned_to  (required) employee user id. The records must belong to the employee's company.
      ids          list of record ids, OR
      select_all   true to assign every 'new' record of the employee's company that matches the
                   optional filters (search, created_by, date_from, date_to), newest last
      limit        optional cap when select_all is used
    """
    admin_user = request.user
    if admin_user.role != 'admin':
        return _forbidden()

    assignee_id = request.data.get('assigned_to')
    try:
        assignee = User.objects.select_related('company').get(
            pk=assignee_id, is_active=True, pending_approval=False, role__in=ASSIGNABLE_ROLES,
        )
    except (User.DoesNotExist, ValueError, TypeError):
        return _bad('Choose a valid employee to assign to.')
    if not assignee.company or assignee.company.code not in TARGET_CODES:
        return _bad('The selected employee does not belong to ASE, Eswari Group or Eswari Capital.')

    base = AgentData.objects.select_related('target_company', 'created_by').filter(status='new')
    skipped = []

    if request.data.get('select_all'):
        # `assigned_to` in the body is the employee to assign to, not a list filter, so only
        # pass the filters that make sense for records that are still unassigned.
        filter_keys = ('search', 'service', 'created_by', 'date_from', 'date_to')
        list_filters = {k: request.data.get(k) for k in filter_keys}
        qs = apply_filters(base.filter(target_company=assignee.company), list_filters, include_status=False)
        qs = qs.order_by('created_at', 'id')
        limit = _int(request.data.get('limit'), MAX_ASSIGN_PER_REQUEST, maximum=MAX_ASSIGN_PER_REQUEST)
        entry_ids = list(qs.values_list('id', flat=True)[:limit])
    else:
        ids = request.data.get('ids') or []
        if not isinstance(ids, list) or not ids:
            return _bad('ids is required (list of record IDs), or set select_all.')
        ids = ids[:MAX_ASSIGN_PER_REQUEST]
        matching = base.filter(id__in=ids)
        wrong_company = matching.exclude(target_company=assignee.company)
        for e in wrong_company:
            skipped.append({
                'id': e.id, 'name': e.name, 'phone': e.phone,
                'reason': f'Belongs to {e.target_company.name}, but {assignee.first_name or assignee.username} works for {assignee.company.name}',
            })
        entry_ids = list(matching.filter(target_company=assignee.company).order_by('created_at', 'id').values_list('id', flat=True))

    if not entry_ids:
        return _bad('No matching records to assign.', skipped=skipped)

    assigned = 0
    now = timezone.now()
    for entry_id in entry_ids:
        try:
            with transaction.atomic():
                entry = (AgentData.objects.select_for_update()
                         .select_related('target_company', 'created_by').get(pk=entry_id))
                if entry.status != 'new':
                    raise _SkipRecord('Already processed')
                lead_type, lead_id = _create_lead(entry, assignee, admin_user)
                entry.status = 'assigned'
                entry.assigned_to = assignee
                entry.assigned_by = admin_user
                entry.assigned_at = now
                entry.lead_type = lead_type
                entry.lead_id = lead_id
                entry.save()
            assigned += 1
        except _SkipRecord as exc:
            e = AgentData.objects.filter(pk=entry_id).first()
            skipped.append({'id': entry_id, 'name': e.name if e else '', 'phone': e.phone if e else '', 'reason': str(exc)})
        except Exception as exc:  # one bad record must not stop the rest
            logger.exception('Agent data assign failed for %s', entry_id)
            e = AgentData.objects.filter(pk=entry_id).first()
            skipped.append({'id': entry_id, 'name': e.name if e else '', 'phone': e.phone if e else '', 'reason': f'Error: {exc}'})

    if assigned:
        _notify_assignment(assignee, assigned, admin_user)

    assignee_name = f"{assignee.first_name} {assignee.last_name}".strip() or assignee.username
    return Response({
        'message': f'{assigned} leads assigned to {assignee_name}.',
        'assigned': assigned,
        'skipped': skipped,
    })


# ───────────────────────────── notifications ─────────────────────────────

def _notify_assignment(assignee, count, admin_user):
    """Tell the employee (push + in-app + realtime) and refresh lead lists. Never fails the request."""
    company = assignee.company
    text = f'{count} new lead{"s" if count != 1 else ""} assigned to you from agent data.'
    try:
        from notifications.utils import send_push_notification
        send_push_notification(
            user=assignee,
            title='New leads assigned',
            message=text,
            notification_type='lead_assigned',
            data={'count': count},
            company=company,
        )
    except Exception:
        logger.exception('Agent data: push notification failed')
    try:
        from eswari_crm.ws_utils import notify_user, notify_company, notify_ase_data_changed
        notify_user(assignee.id, 'lead_assigned', {'message': text, 'count': count})
        if company.code in ASE_CODES:
            notify_ase_data_changed('leads', 'created')
        else:
            notify_company(company.id, 'lead_created', {'entity': 'leads', 'action': 'created'})
    except Exception:
        logger.exception('Agent data: realtime notification failed')


def _notify_admins_new_data(agent, company, count):
    """Tell admins new agent data is waiting. Never fails the request."""
    try:
        from eswari_crm.ws_utils import notify_role
        agent_name = f"{agent.first_name} {agent.last_name}".strip() or agent.username
        notify_role('admin', 'agent_data_submitted', {
            'message': f'{agent_name} added {count} record{"s" if count != 1 else ""} for {company.name}.',
            'count': count,
            'company_id': company.id,
        })
    except Exception:
        logger.exception('Agent data: admin realtime notification failed')
