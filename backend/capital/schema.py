"""
OpenAPI (Swagger / Postman) descriptions for the extra Eswari Capital list filters.

The standard filters (filterset_fields, search, ordering, page) are documented automatically.
These are the ones read by CapitalFilterMixin.extra_filters(), which drf-spectacular cannot see.
Only the API docs use this file.
"""
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiExample, OpenApiParameter, extend_schema, extend_schema_view

TAG = ['Capital']


def _q(name, description, type_=OpenApiTypes.STR, enum=None):
    return OpenApiParameter(name=name, type=type_, location=OpenApiParameter.QUERY,
                            required=False, description=description, enum=enum)


SCHEDULE = ['overdue', 'today', 'upcoming', 'none']

COMMON = [
    _q('date_from', 'Added on or after this day, yyyy-mm-dd (India time). A reversed range is swapped.', OpenApiTypes.DATE),
    _q('date_to', 'Added on or before this day, yyyy-mm-dd (India time).', OpenApiTypes.DATE),
    _q('created_by', 'User id of whoever added the record.', OpenApiTypes.INT),
    _q('page_size', 'Rows per page, default 100, maximum 2000.', OpenApiTypes.INT),
]

CALL_FILTERS = COMMON + [
    _q('call_date_from', 'Call made on or after this day, yyyy-mm-dd.', OpenApiTypes.DATE),
    _q('call_date_to', 'Call made on or before this day, yyyy-mm-dd.', OpenApiTypes.DATE),
]
LEAD_FILTERS = COMMON + [
    _q('follow_up', 'Follow-up date: overdue (before today), today, upcoming (after today) or none (not set).', enum=SCHEDULE),
]
LOAN_FILTERS = COMMON + [
    _q('bank', 'Bank name, exact match ignoring case (see filter_options).'),
    _q('amount_min', 'Loan amount at least this much (commas allowed, e.g. 1,00,000).', OpenApiTypes.NUMBER),
    _q('amount_max', 'Loan amount at most this much. If min > max they are swapped.', OpenApiTypes.NUMBER),
]
SERVICE_FILTERS = COMMON + [
    _q('category', 'Group of service types. "other" = any type outside GST / MSME / ITR.',
       enum=['gst', 'msme', 'itr', 'other']),
]
TASK_FILTERS = COMMON + [
    _q('linked', 'What the task is linked to.', enum=['loan', 'service', 'none']),
    _q('due', 'Due date: overdue (still open tasks only), today, upcoming or none (no due date).', enum=SCHEDULE),
]


def _list(parameters, summary):
    return extend_schema(tags=TAG, summary=summary, parameters=parameters)


customers_schema = extend_schema_view(
    list=_list(CALL_FILTERS, 'List calls'),
    counts=extend_schema(
        tags=TAG, summary='Call counts for the count cards',
        description='Totals over every page of the given filters (same params as the list). Leave out '
                    'call_status and is_converted so each card keeps its own count.',
        parameters=CALL_FILTERS, responses={200: OpenApiTypes.OBJECT},
        examples=[OpenApiExample('Counts', response_only=True, value={
            'total': 120, 'converted': 18,
            'by_status': {'pending': 70, 'answered': 30, 'not_answered': 12, 'busy': 5, 'not_interested': 3}})],
    ),
)

leads_schema = extend_schema_view(
    list=_list(LEAD_FILTERS, 'List leads'),
    filter_options=extend_schema(
        tags=TAG, summary='Lead sources in use (for the Source filter)', responses={200: OpenApiTypes.OBJECT},
        examples=[OpenApiExample('Options', response_only=True,
                                 value={'sources': ['agent', 'customer_conversion', 'website']})],
    ),
)

loans_schema = extend_schema_view(
    list=_list(LOAN_FILTERS, 'List loans'),
    filter_options=extend_schema(
        tags=TAG, summary='Banks and loan types in use (for the filters)', responses={200: OpenApiTypes.OBJECT},
        examples=[OpenApiExample('Options', response_only=True,
                                 value={'banks': ['HDFC Bank', 'SBI'], 'loan_types': ['business', 'home', 'personal']})],
    ),
)

services_schema = extend_schema_view(
    list=_list(SERVICE_FILTERS, 'List services'),
    filter_options=extend_schema(
        tags=TAG, summary='Financial years in use (for the filter)', responses={200: OpenApiTypes.OBJECT},
        examples=[OpenApiExample('Options', response_only=True, value={'financial_years': ['2025-26', '2024-25']})],
    ),
)

tasks_schema = extend_schema_view(
    list=_list(TASK_FILTERS, 'List tasks'),
)
