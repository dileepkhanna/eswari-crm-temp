from rest_framework import viewsets, filters, status
from rest_framework.decorators import api_view, permission_classes, action
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.pagination import PageNumberPagination
from django_filters.rest_framework import DjangoFilterBackend
from django.db.models import Q
from django.db import transaction, IntegrityError
from django.utils import timezone
from datetime import datetime
from decimal import Decimal, InvalidOperation

from .models import CapitalCustomer, CapitalLead, CapitalTask, CapitalLoan, CapitalService
from .serializers import CapitalCustomerSerializer, CapitalLeadSerializer, CapitalTaskSerializer, CapitalLoanSerializer, CapitalServiceSerializer
from accounts.permissions import CompanyAccessPermission
from .schema import customers_schema, leads_schema, loans_schema, services_schema, tasks_schema


CAPITAL_CODE = 'ESWARI_CAP'


def get_capital_company(user):
    """Get the Eswari Capital company object."""
    from accounts.models import Company
    return Company.objects.filter(code=CAPITAL_CODE).first()


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def capital_company_info(request):
    """Return the Eswari Capital company info + role-scoped assignable employees."""
    company = get_capital_company(request.user)
    if not company:
        return Response({'error': 'Capital company not configured'}, status=status.HTTP_404_NOT_FOUND)

    from accounts.models import User
    user = request.user

    # Build the list of users this person can assign to
    if user.is_superuser or user.role == 'admin':
        # Admin sees everyone in the Capital company
        qs = User.objects.filter(company=company, role__in=['employee', 'manager', 'admin'], is_active=True)
    elif user.role == 'manager':
        # Manager sees themselves + their direct reports
        qs = User.objects.filter(
            Q(id=user.id) | Q(manager=user, company=company, is_active=True)
        )
    else:
        # Employee sees only themselves
        qs = User.objects.filter(id=user.id)

    employees = qs.values('id', 'first_name', 'last_name', 'username', 'role')

    return Response({
        'id': company.id,
        'name': company.name,
        'code': company.code,
        'current_user_id': user.id,
        'current_user_role': user.role,
        'employees': [
            {
                'id': u['id'],
                'name': f"{u['first_name']} {u['last_name']}".strip() or u['username'],
                'role': u['role'],
            }
            for u in employees
        ],
    })


def get_capital_queryset(qs, user):
    """Scope queryset to Eswari Capital and apply role-based filtering."""
    from accounts.models import Company
    company = Company.objects.filter(code=CAPITAL_CODE).first()
    if not company:
        return qs.none()

    qs = qs.filter(company=company)

    # No role means no logged-in user. Real requests never get here (IsAuthenticated); the API docs
    # generator does, and needs the queryset only to read the model.
    if getattr(user, 'role', None) is None and not getattr(user, 'is_superuser', False):
        return qs.none()
    if user.is_superuser or user.role == 'admin':
        return qs
    if user.role in ['hr']:
        return qs
    if user.role == 'manager':
        employee_ids = list(
            user.__class__.objects.filter(manager=user, is_active=True).values_list('id', flat=True)
        )
        employee_ids.append(user.id)
        return qs.filter(
            Q(assigned_to__id__in=employee_ids) | Q(created_by__id__in=employee_ids)
        ).distinct()
    if user.role == 'employee':
        # Employees see records assigned to them OR created by them
        return qs.filter(
            Q(assigned_to=user) | Q(created_by=user)
        ).distinct()

    return qs.none()


class StandardPagination(PageNumberPagination):
    page_size = 100  # Default 100 rows per page for fast loading
    page_size_query_param = 'page_size'
    max_page_size = 2000  # Maximum allowed


# ── List filters shared by the Capital sections ──────────────────────────────

def _parse_date(value):
    """yyyy-mm-dd -> date, or None if missing/invalid."""
    try:
        return datetime.strptime(str(value).strip(), '%Y-%m-%d').date()
    except (TypeError, ValueError):
        return None


def _parse_id(value):
    value = str(value or '').strip()
    return int(value) if value.isdigit() else None


def _parse_amount(value):
    """'5,00,000' / '500000.50' -> Decimal, or None if missing/invalid/negative."""
    text = str(value or '').replace(',', '').strip()
    if not text:
        return None
    try:
        amount = Decimal(text)
    except InvalidOperation:
        return None
    return amount if amount >= 0 else None


def _date_range(params, from_key, to_key):
    """Both ends of a date range, swapped if entered in reverse order."""
    start, end = _parse_date(params.get(from_key)), _parse_date(params.get(to_key))
    if start and end and start > end:
        start, end = end, start
    return start, end


def _filter_by_day(qs, field, params, from_key='date_from', to_key='date_to'):
    """Filter a DateTimeField by calendar day. With USE_TZ, __date uses TIME_ZONE (Asia/Kolkata)."""
    start, end = _date_range(params, from_key, to_key)
    if start:
        qs = qs.filter(**{f'{field}__date__gte': start})
    if end:
        qs = qs.filter(**{f'{field}__date__lte': end})
    return qs


def _filter_by_schedule(qs, field, value):
    """overdue / today / upcoming / none for a nullable DateTimeField (follow-up, due date)."""
    today = timezone.localdate()
    if value == 'overdue':
        return qs.filter(**{f'{field}__date__lt': today})
    if value == 'today':
        return qs.filter(**{f'{field}__date': today})
    if value == 'upcoming':
        return qs.filter(**{f'{field}__date__gt': today})
    if value == 'none':
        return qs.filter(**{f'{field}__isnull': True})
    return qs


class CapitalFilterMixin:
    """
    Extra list filters on top of filterset_fields / search / ordering:
      date_from, date_to  day the record was added (created_at, local time); reversed range is swapped
      created_by          user id of whoever added the record
    Viewsets add their own through extra_filters().
    """

    def filter_queryset(self, queryset):
        qs = super().filter_queryset(queryset)
        # Only list-style requests carry filter params; detail/update requests use plain lookups
        if self.action not in ('list', 'counts'):
            return qs
        params = self.request.query_params
        qs = _filter_by_day(qs, 'created_at', params)
        created_by = _parse_id(params.get('created_by'))
        if created_by:
            qs = qs.filter(created_by_id=created_by)
        return self.extra_filters(qs, params)

    def extra_filters(self, qs, params):
        return qs


# Service types per category, matching the GST / MSME / ITR groups on the Services page
SERVICE_CATEGORIES = {
    'gst': ['gst_registration', 'gst_filing', 'gst_filing_monthly', 'gst_filing_quarterly', 'gst_amendment',
            'gst_cancellation', 'lut_filing', 'eway_bill', 'gst_consultation'],
    'msme': ['msme_registration', 'msme_certificate', 'msme_amendment'],
    'itr': ['itr_filing', 'income_tax_filing', 'itr_notice', 'tds_filing'],
}


@customers_schema
class CapitalCustomerViewSet(CapitalFilterMixin, viewsets.ModelViewSet):
    serializer_class = CapitalCustomerSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['call_status', 'interest', 'assigned_to', 'is_converted']
    search_fields = ['name', 'phone', 'email', 'company_name', 'notes']
    ordering_fields = ['created_at', 'name', 'call_status']
    ordering = ['-created_at']

    def get_queryset(self):
        return get_capital_queryset(
            CapitalCustomer.objects.select_related('assigned_to', 'created_by', 'company'),
            self.request.user
        )

    def extra_filters(self, qs, params):
        # Day the call was made (call_date), separate from the "Added On" range
        return _filter_by_day(qs, 'call_date', params, 'call_date_from', 'call_date_to')

    @action(detail=False, methods=['get'])
    def counts(self, request):
        """
        Totals for the count cards, over every page of the current filters.
        The page leaves out call_status / is_converted so each card shows its own count.
        """
        from django.db.models import Count
        qs = self.filter_queryset(self.get_queryset()).order_by()
        by_status = {row['call_status']: row['n'] for row in qs.values('call_status').annotate(n=Count('id'))}
        return Response({
            'total': sum(by_status.values()),
            'converted': qs.filter(is_converted=True).count(),
            'by_status': by_status,
        })

    def perform_create(self, serializer):
        """
        Set created_by and company when creating Capital customer.
        Employees are auto-assigned to themselves.
        """
        user = self.request.user
        company = get_capital_company(user)
        if user.role in ['manager', 'employee']:
            # Remove assigned_to from validated_data if present
            validated_data = serializer.validated_data
            if 'assigned_to' in validated_data:
                validated_data.pop('assigned_to')
            
            serializer.save(
                created_by=user,
                company=company,
                assigned_to=user,  # auto-assign to creator
            )
        else:
            serializer.save(created_by=user, company=company)

    def create(self, request, *args, **kwargs):
        try:
            return super().create(request, *args, **kwargs)
        except IntegrityError:
            return Response(
                {'error': 'A customer with this phone number already exists.'},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=True, methods=['post'])
    def convert_to_lead(self, request, pk=None):
        customer = self.get_object()
        if customer.is_converted:
            return Response({'error': 'Already converted'}, status=status.HTTP_400_BAD_REQUEST)

        # Use get_or_create to handle duplicate phone gracefully
        lead, created = CapitalLead.objects.get_or_create(
            phone=customer.phone,
            company=customer.company,
            defaults=dict(
                name=customer.name or '',
                email=customer.email or '',
                status='new',
                source='customer_conversion',
                assigned_to=customer.assigned_to,
                created_by=request.user,
            ),
        )
        # If lead already existed, still mark customer as converted to it
        customer.is_converted = True
        customer.converted_lead_id = str(lead.id)
        customer.save()
        return Response(CapitalLeadSerializer(lead).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=False, methods=['post'])
    def bulk_import(self, request):
        rows = request.data.get('customers', [])
        if not rows:
            return Response({'error': 'No data'}, status=status.HTTP_400_BAD_REQUEST)
        company = get_capital_company(request.user)
        if not company:
            return Response({'error': 'Capital company not found'}, status=status.HTTP_400_BAD_REQUEST)
        to_create = []
        for row in rows:
            to_create.append(CapitalCustomer(
                name=row.get('name', ''),
                phone=row.get('phone', ''),
                email=row.get('email') or None,
                company_name=row.get('company_name', ''),
                call_status=row.get('call_status', 'pending'),
                notes=row.get('notes', ''),
                company=company,
                created_by=request.user,
            ))
        with transaction.atomic():
            created = CapitalCustomer.objects.bulk_create(to_create, batch_size=200, ignore_conflicts=True)
        return Response({'imported': len(created)}, status=status.HTTP_201_CREATED)


@leads_schema
class CapitalLeadViewSet(CapitalFilterMixin, viewsets.ModelViewSet):
    serializer_class = CapitalLeadSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['status', 'source', 'assigned_to']
    search_fields = ['name', 'phone', 'email', 'address', 'description']
    ordering_fields = ['created_at', 'name', 'status', 'follow_up_date']
    ordering = ['-created_at']

    def get_queryset(self):
        return get_capital_queryset(
            CapitalLead.objects.select_related('assigned_to', 'created_by', 'company'),
            self.request.user
        )

    def extra_filters(self, qs, params):
        # follow_up = overdue | today | upcoming | none
        return _filter_by_schedule(qs, 'follow_up_date', str(params.get('follow_up', '') or '').strip())

    @action(detail=False, methods=['get'])
    def filter_options(self, request):
        """Lead sources that exist, for the Source dropdown (source is free text)."""
        qs = self.get_queryset().order_by()
        sources = sorted({s for s in qs.values_list('source', flat=True) if s})
        return Response({'sources': sources})

    def perform_create(self, serializer):
        """
        Set created_by and company when creating Capital lead.
        Employees are auto-assigned to themselves.
        """
        user = self.request.user
        company = get_capital_company(user)
        if user.role in ['manager', 'employee']:
            # Remove assigned_to from validated_data if present
            validated_data = serializer.validated_data
            if 'assigned_to' in validated_data:
                validated_data.pop('assigned_to')
            
            serializer.save(
                created_by=user,
                company=company,
                assigned_to=user,  # auto-assign to creator
            )
        else:
            serializer.save(created_by=user, company=company)

    @action(detail=False, methods=['post'])
    def bulk_import(self, request):
        rows = request.data.get('leads', [])
        if not rows:
            return Response({'error': 'No data'}, status=status.HTTP_400_BAD_REQUEST)
        company = get_capital_company(request.user)
        if not company:
            return Response({'error': 'Capital company not found'}, status=status.HTTP_400_BAD_REQUEST)
        to_create = []
        for row in rows:
            to_create.append(CapitalLead(
                name=row.get('name', ''),
                phone=row.get('phone', ''),
                email=row.get('email', ''),
                address=row.get('address', ''),
                status=row.get('status', 'new'),
                source=row.get('source', 'website'),
                description=row.get('description', ''),
                company=company,
                created_by=request.user,
            ))
        with transaction.atomic():
            created = CapitalLead.objects.bulk_create(to_create, batch_size=200, ignore_conflicts=True)
        return Response({'imported': len(created)}, status=status.HTTP_201_CREATED)


@tasks_schema
class CapitalTaskViewSet(CapitalFilterMixin, viewsets.ModelViewSet):
    serializer_class = CapitalTaskSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['status', 'priority', 'assigned_to']
    # Linked loan / service names too, so search matches what the table shows
    search_fields = ['title', 'description', 'loan__applicant_name', 'loan__phone',
                     'service__client_name', 'service__phone']
    ordering_fields = ['created_at', 'due_date', 'priority']
    ordering = ['-created_at']

    def get_queryset(self):
        return get_capital_queryset(
            CapitalTask.objects.select_related('assigned_to', 'created_by', 'company', 'loan', 'service'),
            self.request.user
        )

    def extra_filters(self, qs, params):
        linked = str(params.get('linked', '') or '').strip()
        if linked == 'loan':
            qs = qs.filter(loan__isnull=False)
        elif linked == 'service':
            qs = qs.filter(service__isnull=False)
        elif linked == 'none':
            qs = qs.filter(loan__isnull=True, service__isnull=True)
        # due = overdue | today | upcoming | none. Overdue means still open, so finished tasks are left out.
        due = str(params.get('due', '') or '').strip()
        qs = _filter_by_schedule(qs, 'due_date', due)
        if due == 'overdue':
            qs = qs.exclude(status__in=['completed', 'rejected'])
        return qs

    def perform_create(self, serializer):
        """
        Set created_by and company when creating Capital task.
        Employees are auto-assigned to themselves.
        """
        user = self.request.user
        company = get_capital_company(user)
        if user.role in ['manager', 'employee']:
            # Remove assigned_to from validated_data if present
            validated_data = serializer.validated_data
            if 'assigned_to' in validated_data:
                validated_data.pop('assigned_to')
            
            serializer.save(
                created_by=user,
                company=company,
                assigned_to=user,  # auto-assign to creator
            )
        else:
            serializer.save(created_by=user, company=company)

    @action(detail=False, methods=['post'])
    def bulk_import(self, request):
        rows = request.data.get('tasks', [])
        if not rows:
            return Response({'error': 'No data'}, status=status.HTTP_400_BAD_REQUEST)
        company = get_capital_company(request.user)
        if not company:
            return Response({'error': 'Capital company not found'}, status=status.HTTP_400_BAD_REQUEST)
        to_create = []
        for row in rows:
            to_create.append(CapitalTask(
                title=row.get('title', ''),
                description=row.get('description', ''),
                status=row.get('status', 'in_progress'),
                priority=row.get('priority', 'medium'),
                company=company,
                created_by=request.user,
            ))
        with transaction.atomic():
            created = CapitalTask.objects.bulk_create(to_create, batch_size=200)
        return Response({'imported': len(created)}, status=status.HTTP_201_CREATED)


@loans_schema
class CapitalLoanViewSet(CapitalFilterMixin, viewsets.ModelViewSet):
    serializer_class = CapitalLoanSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['status', 'loan_type', 'assigned_to']

    def extra_filters(self, qs, params):
        bank = str(params.get('bank', '') or '').strip()
        if bank:
            qs = qs.filter(bank_name__iexact=bank)
        low, high = _parse_amount(params.get('amount_min')), _parse_amount(params.get('amount_max'))
        if low is not None and high is not None and low > high:
            low, high = high, low
        if low is not None:
            qs = qs.filter(loan_amount__gte=low)
        if high is not None:
            qs = qs.filter(loan_amount__lte=high)
        return qs

    @action(detail=False, methods=['get'])
    def filter_options(self, request):
        """Bank names and loan types that exist in the records this user can see (custom types included)."""
        qs = self.get_queryset().order_by()
        banks = sorted({b.strip() for b in qs.values_list('bank_name', flat=True) if b and b.strip()}, key=str.lower)
        types = sorted({t for t in qs.values_list('loan_type', flat=True) if t})
        return Response({'banks': banks, 'loan_types': types})
    search_fields = ['applicant_name', 'phone', 'email', 'bank_name']
    ordering_fields = ['created_at', 'loan_amount', 'status']
    ordering = ['-created_at']

    def get_queryset(self):
        return get_capital_queryset(
            CapitalLoan.objects.select_related('assigned_to', 'created_by', 'company').only(
                'id', 'applicant_name', 'phone', 'email', 'address', 'loan_type',
                'loan_amount', 'tenure_months', 'interest_rate', 'bank_name', 'status',
                'notes', 'created_at', 'updated_at',
                'assigned_to__id', 'assigned_to__first_name', 'assigned_to__last_name', 'assigned_to__username',
                'created_by__id', 'created_by__first_name', 'created_by__last_name', 'created_by__username',
                'company__id'
            ),
            self.request.user
        )

    def perform_create(self, serializer):
        """
        Set created_by and company when creating Capital loan.
        Employees are auto-assigned to themselves.
        """
        user = self.request.user
        company = get_capital_company(user)
        if user.role in ['manager', 'employee']:
            # Remove assigned_to from validated_data if present
            validated_data = serializer.validated_data
            if 'assigned_to' in validated_data:
                validated_data.pop('assigned_to')
            
            serializer.save(
                created_by=user,
                company=company,
                assigned_to=user,  # auto-assign to creator
            )
        else:
            serializer.save(created_by=user, company=company)

    def get_serializer_context(self):
        """Add company to serializer context for validation"""
        context = super().get_serializer_context()
        context['company'] = get_capital_company(self.request.user)
        return context

    def create(self, request, *args, **kwargs):
        try:
            return super().create(request, *args, **kwargs)
        except IntegrityError:
            return Response(
                {'error': 'A loan of this type already exists for this phone number.'},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=False, methods=['post'])
    def bulk_import(self, request):
        rows = request.data.get('loans', [])
        if not rows:
            return Response({'error': 'No data'}, status=status.HTTP_400_BAD_REQUEST)
        company = get_capital_company(request.user)
        if not company:
            return Response({'error': 'Capital company not found'}, status=status.HTTP_400_BAD_REQUEST)
        to_create = []
        for row in rows:
            to_create.append(CapitalLoan(
                applicant_name=row.get('applicant_name', ''),
                phone=row.get('phone', ''),
                email=row.get('email') or None,
                loan_type=row.get('loan_type', 'personal'),
                loan_amount=row.get('loan_amount') or None,
                tenure_months=row.get('tenure_months') or None,
                bank_name=row.get('bank_name', ''),
                status=row.get('status', 'inquiry'),
                notes=row.get('notes', ''),
                company=company,
                created_by=request.user,
            ))
        with transaction.atomic():
            created = CapitalLoan.objects.bulk_create(to_create, batch_size=200)
        return Response({'imported': len(created)}, status=status.HTTP_201_CREATED)


@services_schema
class CapitalServiceViewSet(CapitalFilterMixin, viewsets.ModelViewSet):
    serializer_class = CapitalServiceSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardPagination
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['status', 'service_type', 'assigned_to', 'business_type', 'financial_year']
    search_fields = ['client_name', 'phone', 'email', 'business_name', 'pan_number', 'gstin']

    def extra_filters(self, qs, params):
        # category = gst | msme | itr | other (other = any type outside those groups)
        category = str(params.get('category', '') or '').strip().lower()
        if category in SERVICE_CATEGORIES:
            qs = qs.filter(service_type__in=SERVICE_CATEGORIES[category])
        elif category == 'other':
            grouped = [t for types in SERVICE_CATEGORIES.values() for t in types]
            qs = qs.exclude(service_type__in=grouped)
        return qs

    @action(detail=False, methods=['get'])
    def filter_options(self, request):
        """Financial years that exist in the records this user can see."""
        qs = self.get_queryset().order_by()
        years = sorted({y.strip() for y in qs.values_list('financial_year', flat=True) if y and y.strip()}, reverse=True)
        return Response({'financial_years': years})
    ordering_fields = ['created_at', 'status', 'service_type']
    ordering = ['-created_at']

    def get_queryset(self):
        return get_capital_queryset(
            CapitalService.objects.select_related('assigned_to', 'created_by', 'company').only(
                'id', 'client_name', 'phone', 'email', 'business_name', 'service_type',
                'status', 'financial_year', 'business_type', 'turnover_range', 'income_slab',
                'pan_number', 'gstin', 'notes', 'created_at', 'updated_at',
                'assigned_to__id', 'assigned_to__first_name', 'assigned_to__last_name', 'assigned_to__username',
                'created_by__id', 'created_by__first_name', 'created_by__last_name', 'created_by__username',
                'company__id'
            ),
            self.request.user
        )

    def perform_create(self, serializer):
        """
        Set created_by and company when creating Capital service.
        Employees are auto-assigned to themselves.
        """
        user = self.request.user
        company = get_capital_company(user)
        if user.role in ['manager', 'employee']:
            # Remove assigned_to from validated_data if present
            validated_data = serializer.validated_data
            if 'assigned_to' in validated_data:
                validated_data.pop('assigned_to')
            
            serializer.save(
                created_by=user,
                company=company,
                assigned_to=user,  # auto-assign to creator
            )
        else:
            serializer.save(created_by=user, company=company)

    def get_serializer_context(self):
        """Add company to serializer context for validation"""
        context = super().get_serializer_context()
        context['company'] = get_capital_company(self.request.user)
        return context

    def create(self, request, *args, **kwargs):
        try:
            return super().create(request, *args, **kwargs)
        except IntegrityError:
            return Response(
                {'error': 'A record for this service type and financial year already exists for this phone number.'},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=False, methods=['post'])
    def bulk_import(self, request):
        rows = request.data.get('services', [])
        if not rows:
            return Response({'error': 'No data'}, status=status.HTTP_400_BAD_REQUEST)
        company = get_capital_company(request.user)
        if not company:
            return Response({'error': 'Capital company not found'}, status=status.HTTP_400_BAD_REQUEST)
        to_create = []
        for row in rows:
            to_create.append(CapitalService(
                client_name=row.get('client_name', ''),
                phone=row.get('phone', ''),
                email=row.get('email') or None,
                pan_number=row.get('pan_number', ''),
                business_name=row.get('business_name', ''),
                service_type=row.get('service_type', 'gst_registration'),
                financial_year=row.get('financial_year', ''),
                status=row.get('status', 'inquiry'),
                notes=row.get('notes', ''),
                company=company,
                created_by=request.user,
            ))
        with transaction.atomic():
            created = CapitalService.objects.bulk_create(to_create, batch_size=200)
        return Response({'imported': len(created)}, status=status.HTTP_201_CREATED)



# Advanced Features ViewSets

from .models import LoanDocument, LoanApprovalStage, BankInterestRate, BankLoanStatus
from .serializers import (
    LoanDocumentSerializer, LoanApprovalStageSerializer,
    BankInterestRateSerializer, BankLoanStatusSerializer, CapitalLoanDetailSerializer
)


class LoanDocumentViewSet(viewsets.ModelViewSet):
    serializer_class = LoanDocumentSerializer
    permission_classes = [CompanyAccessPermission]
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    filterset_fields = ['loan', 'document_type', 'status']
    ordering_fields = ['document_type', 'created_at']
    ordering = ['document_type']
    
    def get_queryset(self):
        user = self.request.user
        base_queryset = LoanDocument.objects.select_related('loan', 'verified_by')
        return get_capital_queryset(base_queryset, user)
    
    @action(detail=True, methods=['post'])
    def verify(self, request, pk=None):
        """Mark document as verified"""
        document = self.get_object()
        document.status = 'verified'
        document.verified_by = request.user
        document.verified_at = timezone.now()
        document.save()
        serializer = self.get_serializer(document)
        return Response(serializer.data)
    
    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        """Mark document as rejected"""
        document = self.get_object()
        document.status = 'rejected'
        document.notes = request.data.get('notes', document.notes)
        document.save()
        serializer = self.get_serializer(document)
        return Response(serializer.data)


class LoanApprovalStageViewSet(viewsets.ModelViewSet):
    serializer_class = LoanApprovalStageSerializer
    permission_classes = [CompanyAccessPermission]
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    filterset_fields = ['loan', 'stage', 'status', 'assigned_to']
    ordering_fields = ['created_at', 'stage']
    ordering = ['created_at']
    
    def get_queryset(self):
        user = self.request.user
        base_queryset = LoanApprovalStage.objects.select_related('loan', 'assigned_to', 'completed_by')
        return get_capital_queryset(base_queryset, user)
    
    @action(detail=True, methods=['post'])
    def complete(self, request, pk=None):
        """Mark stage as completed"""
        stage = self.get_object()
        stage.status = 'completed'
        stage.completed_by = request.user
        stage.completed_at = timezone.now()
        stage.notes = request.data.get('notes', stage.notes)
        stage.save()
        serializer = self.get_serializer(stage)
        return Response(serializer.data)
    
    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        """Mark stage as rejected"""
        stage = self.get_object()
        stage.status = 'rejected'
        stage.notes = request.data.get('notes', stage.notes)
        stage.save()
        serializer = self.get_serializer(stage)
        return Response(serializer.data)
    
    @action(detail=False, methods=['post'])
    def initialize_workflow(self, request):
        """Initialize all approval stages for a loan"""
        loan_id = request.data.get('loan_id')
        if not loan_id:
            return Response({'error': 'loan_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        try:
            loan = CapitalLoan.objects.get(id=loan_id)
        except CapitalLoan.DoesNotExist:
            return Response({'error': 'Loan not found'}, status=status.HTTP_404_NOT_FOUND)
        
        # Create all stages
        stages = []
        for stage_choice, _ in LoanApprovalStage.STAGE_CHOICES:
            stage, created = LoanApprovalStage.objects.get_or_create(
                loan=loan,
                stage=stage_choice,
                defaults={'assigned_to': loan.assigned_to}
            )
            stages.append(stage)
        
        serializer = self.get_serializer(stages, many=True)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class BankInterestRateViewSet(viewsets.ModelViewSet):
    serializer_class = BankInterestRateSerializer
    permission_classes = [CompanyAccessPermission]
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    filterset_fields = ['bank_name', 'loan_type', 'is_active']
    ordering_fields = ['bank_name', 'min_interest_rate', 'created_at']
    ordering = ['bank_name', 'loan_type']
    
    def get_queryset(self):
        user = self.request.user
        company = get_capital_company(user)
        return BankInterestRate.objects.filter(company=company)
    
    def perform_create(self, serializer):
        company = get_capital_company(self.request.user)
        serializer.save(company=company)
    
    @action(detail=False, methods=['post'])
    def calculate_emi(self, request):
        """Calculate EMI for given parameters"""
        principal = Decimal(request.data.get('principal', 0))
        annual_rate = Decimal(request.data.get('annual_rate', 0))
        tenure_months = int(request.data.get('tenure_months', 0))
        
        if principal <= 0 or tenure_months <= 0:
            return Response({'error': 'Invalid parameters'}, status=status.HTTP_400_BAD_REQUEST)
        
        emi = BankInterestRate.calculate_emi(principal, annual_rate, tenure_months)
        total_payment = BankInterestRate.calculate_total_payment(emi, tenure_months)
        total_interest = BankInterestRate.calculate_total_interest(total_payment, principal)
        
        return Response({
            'principal': float(principal),
            'annual_rate': float(annual_rate),
            'tenure_months': tenure_months,
            'monthly_emi': float(emi),
            'total_payment': float(total_payment),
            'total_interest': float(total_interest),
        })
    
    @action(detail=False, methods=['get'])
    def compare_rates(self, request):
        """Compare interest rates across banks for a loan type"""
        loan_type = request.query_params.get('loan_type')
        loan_amount = Decimal(request.query_params.get('loan_amount', 0))
        
        if not loan_type:
            return Response({'error': 'loan_type is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        queryset = self.get_queryset().filter(loan_type=loan_type, is_active=True)
        
        if loan_amount > 0:
            queryset = queryset.filter(
                min_loan_amount__lte=loan_amount,
                max_loan_amount__gte=loan_amount
            )
        
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)


class BankLoanStatusViewSet(viewsets.ModelViewSet):
    serializer_class = BankLoanStatusSerializer
    permission_classes = [CompanyAccessPermission]
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    filterset_fields = ['loan', 'bank_name', 'status']
    ordering_fields = ['updated_at', 'submitted_date']
    ordering = ['-updated_at']
    
    def get_queryset(self):
        user = self.request.user
        base_queryset = BankLoanStatus.objects.select_related('loan', 'last_updated_by')
        return get_capital_queryset(base_queryset, user)
    
    def perform_create(self, serializer):
        serializer.save(last_updated_by=self.request.user)
    
    def perform_update(self, serializer):
        serializer.save(last_updated_by=self.request.user)
