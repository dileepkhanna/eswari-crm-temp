"""
OpenAPI (Swagger / Postman) descriptions for the Agent Data endpoints.

These are plain function views that read request.query_params / request.data directly,
so drf-spectacular cannot see their parameters on its own. Only the API docs use this file.
"""
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiExample, OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers

TAG = ['Agent Data']


def _q(name, description, type_=OpenApiTypes.STR, enum=None):
    return OpenApiParameter(name=name, type=type_, location=OpenApiParameter.QUERY,
                            required=False, description=description, enum=enum)


LIST_FILTERS = [
    _q('search', 'Name, location or email. Phone-looking input is matched on digits '
                 '(e.g. "+91 98765-43210" finds 9876543210).'),
    _q('stage', 'Where the record is now. Preferred over `status`.',
       enum=['waiting', 'lead', 'task', 'done', 'closed', 'rejected', 'removed']),
    _q('status', 'Older filter, kept for compatibility. Use `stage` instead.', enum=['new', 'assigned', 'rejected']),
    _q('company', 'Target company id (see /agent-data/companies/).', OpenApiTypes.INT),
    _q('service', 'Service key from the company\'s `services` list, or "custom".'),
    _q('created_by', 'Admin only: agent user id (see /agent-data/agents/).', OpenApiTypes.INT),
    _q('assigned_to', 'Admin only: employee user id the record was assigned to.', OpenApiTypes.INT),
    _q('date_from', 'Added on or after this day, yyyy-mm-dd (India time). A reversed range is swapped.', OpenApiTypes.DATE),
    _q('date_to', 'Added on or before this day, yyyy-mm-dd (India time).', OpenApiTypes.DATE),
    _q('page', 'Page number, starting at 1.', OpenApiTypes.INT),
    _q('page_size', 'Rows per page, default 50, maximum 200.', OpenApiTypes.INT),
]

ENTRY_EXAMPLE = {
    'id': 12, 'name': 'Ravi Kumar', 'phone': '9876543210', 'email': '', 'location': 'Vijayawada',
    'notes': 'Wants a 2BHK', 'status': 'assigned', 'reject_reason': '',
    'company_id': 1, 'company_name': 'Eswari Group', 'company_code': 'ESWARI',
    'created_by_id': 40, 'created_by_name': 'Agent One',
    'assigned_to_id': 7, 'assigned_to_name': 'Dileep Lekkala', 'assigned_by_name': 'Admin',
    'assigned_at': '2026-12-20T11:05:00+05:30', 'lead_type': 'lead', 'lead_id': 311,
    'services': ['apartment'], 'custom_service': '', 'services_display': ['Apartment'],
    'created_at': '2026-12-19T16:42:10+05:30',
    'progress': {
        'stage': 'task', 'label': 'Converted to task',
        'steps': [{'key': 'submitted', 'label': 'Submitted', 'done': True, 'date': '2026-12-19T16:42:10+05:30',
                   'detail': '', 'state': 'done'}],
        'lead': {'status': 'hot', 'status_label': 'Hot', 'updated_at': '2026-12-21T10:00:00+05:30'},
        'task': {'status': 'in_progress', 'status_label': 'In Progress', 'updated_at': '2026-12-22T09:30:00+05:30'},
        'files': [],
    },
}

ENTRY_BODY = inline_serializer('AgentDataEntryInput', {
    'name': serializers.CharField(help_text='Required. Up to 100 characters.'),
    'phone': serializers.CharField(help_text='Required. 10 to 15 digits; spaces, dashes and +91 are removed.'),
    'company': serializers.IntegerField(help_text='Required on create: target company id.'),
    'email': serializers.EmailField(required=False),
    'location': serializers.CharField(required=False),
    'notes': serializers.CharField(required=False),
    'services': serializers.ListField(child=serializers.CharField(), required=False,
                                      help_text='Service keys from the company\'s list. Include "custom" with custom_service.'),
    'custom_service': serializers.CharField(required=False, help_text='Free text, used when services contains "custom".'),
})

ENTRY_PATCH = inline_serializer('AgentDataEntryUpdate', {
    'name': serializers.CharField(required=False),
    'phone': serializers.CharField(required=False),
    'email': serializers.EmailField(required=False),
    'location': serializers.CharField(required=False),
    'notes': serializers.CharField(required=False),
    'services': serializers.ListField(child=serializers.CharField(), required=False),
    'custom_service': serializers.CharField(required=False),
})

IDS_BODY = inline_serializer('AgentDataIds', {
    'ids': serializers.ListField(child=serializers.IntegerField(), help_text='Record ids.'),
})

companies_schema = extend_schema(
    tags=TAG, summary='Companies an agent can submit data for',
    description='Agents and admins. Each company lists its services (the "custom" option is added by the app).',
    responses={200: OpenApiTypes.OBJECT},
    examples=[OpenApiExample('Companies', response_only=True, value=[
        {'id': 3, 'name': 'ASE Technologies', 'code': 'ASE',
         'services': [{'value': 'website', 'label': 'Website Development'}, {'value': 'seo', 'label': 'SEO'}]},
        {'id': 1, 'name': 'Eswari Group', 'code': 'ESWARI',
         'services': [{'value': 'apartment', 'label': 'Apartment'}, {'value': 'plot', 'label': 'Plot'}]},
    ])],
)

entries_list_schema = extend_schema(
    methods=['GET'], tags=TAG, summary='List agent data',
    description='Agents get their own records; admins get every record. `counts` follow the other filters '
                '(everything except stage/status), so they can label the stage tabs.',
    parameters=LIST_FILTERS, responses={200: OpenApiTypes.OBJECT},
    examples=[OpenApiExample('Page of records', response_only=True, value={
        'results': [ENTRY_EXAMPLE], 'count': 1, 'page': 1, 'total_pages': 1,
        'counts': {'waiting': 4, 'lead': 2, 'task': 1, 'done': 1, 'closed': 0, 'rejected': 1, 'removed': 0,
                   'all': 9, 'new': 4, 'assigned': 4},
    })],
)

entries_create_schema = extend_schema(
    methods=['POST'], tags=TAG, summary='Add one record (agents only)',
    description='Fails with 400 if the number was already submitted for that company, or is already a lead there.',
    request=ENTRY_BODY, responses={201: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT},
    examples=[
        OpenApiExample('New record', request_only=True, value={
            'name': 'Ravi Kumar', 'phone': '+91 98765 43210', 'company': 1, 'location': 'Vijayawada',
            'notes': 'Wants a 2BHK', 'services': ['apartment']}),
        OpenApiExample('Error', response_only=True, status_codes=['400'],
                       value={'error': 'The number 9876543210 was already submitted for Eswari Group.'}),
    ],
)

entry_update_schema = extend_schema(
    methods=['PATCH'], tags=TAG, summary='Edit a record (agent, while it is still waiting)',
    request=ENTRY_PATCH, responses={200: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT},
)

entry_delete_schema = extend_schema(
    methods=['DELETE'], tags=TAG, summary='Delete a record (agent, while it is still waiting)',
    responses={204: None},
)

stats_schema = extend_schema(
    tags=TAG, summary='Dashboard counts',
    description='Agents: own records, with `progress` per stage. Admins: every record, `progress` is null.',
    responses={200: OpenApiTypes.OBJECT},
    examples=[OpenApiExample('Agent stats', response_only=True, value={
        'total': 9, 'new': 4, 'assigned': 4, 'rejected': 1, 'today': 2,
        'progress': {'waiting': 4, 'lead': 2, 'task': 1, 'done': 1, 'closed': 0, 'rejected': 1, 'removed': 0},
        'by_company': [{'company_id': 1, 'company_name': 'Eswari Group', 'company_code': 'ESWARI',
                        'total': 5, 'new': 2, 'assigned': 3, 'rejected': 0}],
    })],
)

bulk_upload_schema = extend_schema(
    tags=TAG, summary='Upload an Excel / CSV file (agents only)',
    description='multipart/form-data with `file` (.xlsx or .csv, up to 5 MB / 5000 rows) and `company` (id). '
                'Columns: name, phone (required), location, notes, email, services.',
    request={'multipart/form-data': inline_serializer('AgentDataUpload', {
        'file': serializers.FileField(), 'company': serializers.IntegerField()})},
    responses={200: OpenApiTypes.OBJECT},
    examples=[OpenApiExample('Upload result', response_only=True, value={
        'message': 'Upload complete. 18 records added.', 'created': 18, 'duplicates': 2, 'invalid': 1,
        'errors': ['Row 7: phone must be 10 to 15 digits'], 'total_rows': 21})],
)

template_schema = extend_schema(
    tags=TAG, summary='Download the Excel upload template', auth=[],
    responses={(200, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'): OpenApiTypes.BINARY},
)

employees_schema = extend_schema(
    tags=TAG, summary='Employees a company\'s records can be assigned to (admin only)',
    parameters=[OpenApiParameter('company', OpenApiTypes.INT, OpenApiParameter.QUERY, required=True,
                                 description='Target company id.')],
    responses={200: OpenApiTypes.OBJECT},
    examples=[OpenApiExample('Employees', response_only=True, value=[
        {'id': 7, 'name': 'Dileep Lekkala', 'role': 'employee', 'label': 'Dileep Lekkala (Employee)'}])],
)

agents_schema = extend_schema(
    tags=TAG, summary='Active agents (admin only)', responses={200: OpenApiTypes.OBJECT},
    examples=[OpenApiExample('Agents', response_only=True, value=[{'id': 40, 'name': 'Agent One'}])],
)

assign_schema = extend_schema(
    tags=TAG, summary='Assign records to an employee (admin only)',
    description='Each record becomes a lead in that employee\'s company. Either send `ids`, or `select_all: true` '
                'with optional `limit` and list filters (search, service, created_by, date_from, date_to) to assign '
                'waiting records of the employee\'s company, oldest first. Records of another company are skipped.',
    request=inline_serializer('AgentDataAssign', {
        'assigned_to': serializers.IntegerField(help_text='Employee user id.'),
        'ids': serializers.ListField(child=serializers.IntegerField(), required=False),
        'select_all': serializers.BooleanField(required=False),
        'limit': serializers.IntegerField(required=False, help_text='With select_all; at most 2000.'),
        'search': serializers.CharField(required=False),
        'service': serializers.CharField(required=False),
        'created_by': serializers.IntegerField(required=False),
        'date_from': serializers.DateField(required=False),
        'date_to': serializers.DateField(required=False),
    }),
    responses={200: OpenApiTypes.OBJECT},
    examples=[
        OpenApiExample('Selected records', request_only=True, value={'assigned_to': 7, 'ids': [12, 13]}),
        OpenApiExample('All waiting, filtered', request_only=True,
                       value={'assigned_to': 7, 'select_all': True, 'limit': 50, 'service': 'plot'}),
        OpenApiExample('Result', response_only=True, value={
            'message': '2 leads assigned to Dileep Lekkala.', 'assigned': 2,
            'skipped': [{'id': 14, 'name': 'Sita', 'phone': '9876500000', 'reason': 'Already processed'}]}),
    ],
)

reject_schema = extend_schema(
    tags=TAG, summary='Reject waiting records (admin only)',
    request=inline_serializer('AgentDataReject', {
        'ids': serializers.ListField(child=serializers.IntegerField()),
        'reason': serializers.CharField(required=False),
    }),
    responses={200: OpenApiTypes.OBJECT},
    examples=[OpenApiExample('Result', response_only=True, value={'message': '2 records rejected.', 'updated': 2})],
)

bulk_delete_schema = extend_schema(
    tags=TAG, summary='Delete records (admin only)', request=IDS_BODY, responses={200: OpenApiTypes.OBJECT},
    examples=[OpenApiExample('Result', response_only=True, value={'message': '3 records deleted.', 'deleted': 3})],
)
