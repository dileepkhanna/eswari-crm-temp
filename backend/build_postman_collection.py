"""Build eswari-crm.postman_collection.json from eswari-crm-openapi.yml (only /api/v1/ routes)."""
# Rebuild the Postman collection after the API changes:
#   cd backend
#   python manage.py spectacular --file ..\eswari-crm-openapi.yml
#   python build_postman_collection.py

import json
import re
import uuid
from collections import OrderedDict

import yaml

SRC = '../eswari-crm-openapi.yml'
OUT = '../eswari-crm.postman_collection.json'
PREFIX = '/api/v1/'
METHOD_ORDER = ['get', 'post', 'put', 'patch', 'delete']

spec = yaml.safe_load(open(SRC, encoding='utf-8'))
components = spec.get('components', {}).get('schemas', {})

# Folder names for the first path segment after /api/v1/
FOLDER_NAMES = {
    'auth': 'Auth & Users', 'agent-data': 'Agent Data', 'capital': 'Eswari Capital',
    'ase-leads': 'ASE Leads', 'ase': 'ASE', 'leads': 'Eswari Group Leads', 'customers': 'Eswari Group Customers',
    'tasks': 'Tasks', 'projects': 'Projects', 'announcements': 'Announcements', 'teams': 'Teams',
    'notifications': 'Notifications', 'leaves': 'Leaves', 'holidays': 'Holidays', 'birthdays': 'Birthdays',
    'insights': 'Analytics', 'activity-logs': 'Activity Logs', 'bulk': 'Bulk Operations',
    'tech': 'Tech Projects', 'settings': 'App Settings', 'health': 'Health',
    'app-settings': 'App Settings', 'allocations': 'Allocations', 'hr': 'HR Reports', 'documentation': 'Documentation',
}


def resolve(schema):
    while isinstance(schema, dict) and '$ref' in schema:
        schema = components.get(schema['$ref'].split('/')[-1], {})
    return schema or {}


def sample(schema, depth=0, for_request=True):
    """A small example value for a schema."""
    schema = resolve(schema)
    if depth > 4:
        return None
    if 'example' in schema:
        return schema['example']
    for key in ('allOf', 'oneOf', 'anyOf'):
        if schema.get(key):
            parts = [resolve(s) for s in schema[key]]
            if key == 'allOf':
                merged = {}
                for p in parts:
                    v = sample(p, depth + 1, for_request)
                    if isinstance(v, dict):
                        merged.update(v)
                return merged or sample(parts[0], depth + 1, for_request)
            return sample(parts[0], depth + 1, for_request)
    if schema.get('enum'):
        values = [v for v in schema['enum'] if v not in (None, '')]
        return values[0] if values else ''
    t = schema.get('type')
    fmt = schema.get('format', '')
    if t == 'object' or 'properties' in schema:
        out = OrderedDict()
        for name, prop in (schema.get('properties') or {}).items():
            prop_r = resolve(prop)
            if for_request and prop_r.get('readOnly'):
                continue
            out[name] = sample(prop, depth + 1, for_request)
        return out
    if t == 'array':
        item = sample(schema.get('items', {}), depth + 1, for_request)
        return [] if item is None else [item]
    if t == 'integer':
        return 1
    if t == 'number':
        return 0
    if t == 'boolean':
        return False
    if t == 'string':
        return {'date': '2026-12-01', 'date-time': '2026-12-01T10:00:00+05:30', 'email': 'name@example.com',
                'uri': 'https://example.com', 'uuid': str(uuid.uuid4()), 'binary': ''}.get(fmt, '')
    return None


def first_example(content):
    examples = content.get('examples') or {}
    for ex in examples.values():
        if 'value' in ex:
            return ex['value']
    return content.get('example')


LOGGED_OUT_PATHS = {
    '/api/v1/auth/login/', '/api/v1/auth/token/refresh/', '/api/v1/auth/setup/check/', '/api/v1/auth/setup/admin/',
    '/api/v1/auth/invite/validate/', '/api/v1/auth/invite/register/', '/api/v1/health/',
}


def is_public(op):
    # drf-spectacular leaves "security" out for endpoints that need no login (AllowAny / auth=[])
    sec = op.get('security')
    return sec is None or sec == [] or (isinstance(sec, list) and {} in sec)


def describe_param(p):
    s = resolve(p.get('schema', {}))
    text = p.get('description', '') or ''
    if s.get('enum'):
        text += (' ' if text else '') + 'Options: ' + ', '.join(str(v) for v in s['enum'] if v not in (None, ''))
    return text.strip()


def build_request(path, method, op):
    seg_path = path[1:].rstrip('/').split('/')
    url_path = [re.sub(r'^\{(\w+)\}$', r':\1', s) for s in seg_path] + ['']
    query, variables = [], []
    for p in op.get('parameters', []):
        p = resolve(p)
        if p.get('in') == 'query':
            s = resolve(p.get('schema', {}))
            value = ''
            if s.get('enum'):
                value = str([v for v in s['enum'] if v not in (None, '')][0])
            elif p['name'] == 'page':
                value = '1'
            query.append({'key': p['name'], 'value': value, 'description': describe_param(p),
                          'disabled': not p.get('required', False)})
        elif p.get('in') == 'path':
            variables.append({'key': p['name'], 'value': '1', 'description': p.get('description', '')})

    request = OrderedDict()
    request['method'] = method.upper()
    request['header'] = [{'key': 'Accept', 'value': 'application/json'}]
    body = (op.get('requestBody') or {}).get('content', {})
    if 'application/json' in body:
        c = body['application/json']
        value = first_example(c)
        if value is None:
            value = sample(c.get('schema', {}))
        request['header'].append({'key': 'Content-Type', 'value': 'application/json'})
        request['body'] = {'mode': 'raw', 'raw': json.dumps(value, indent=2, ensure_ascii=False),
                           'options': {'raw': {'language': 'json'}}}
    elif 'multipart/form-data' in body:
        s = resolve(body['multipart/form-data'].get('schema', {}))
        form = []
        for name, prop in (s.get('properties') or {}).items():
            prop = resolve(prop)
            if prop.get('readOnly'):
                continue
            if prop.get('format') == 'binary':
                form.append({'key': name, 'type': 'file', 'src': []})
            else:
                v = sample(prop)
                form.append({'key': name, 'type': 'text', 'value': '' if v is None else str(v)})
        request['body'] = {'mode': 'formdata', 'formdata': form}
    request['url'] = {'raw': '{{baseUrl}}/' + '/'.join(url_path) + ('?' + '&'.join(
        f"{q['key']}={q['value']}" for q in query if not q['disabled']) if any(not q['disabled'] for q in query) else ''),
        'host': ['{{baseUrl}}'], 'path': url_path}
    if query:
        request['url']['query'] = query
    if variables:
        request['url']['variable'] = variables
    desc = '\n\n'.join(x for x in [op.get('summary', ''), op.get('description', '')] if x)
    if desc:
        request['description'] = desc
    # Endpoints used before / without logging in. Sending an expired token there would make the
    # server answer 401, so they send none. (Some other views are AllowAny but return empty data
    # without a login, so they keep the token.)
    if path in LOGGED_OUT_PATHS:
        request['auth'] = {'type': 'noauth'}
    return request


def build_responses(op):
    out = []
    for code, resp in (op.get('responses') or {}).items():
        content = (resp.get('content') or {}).get('application/json')
        if not content:
            continue
        examples = content.get('examples') or {}
        for name, ex in examples.items():
            if 'value' not in ex:
                continue
            out.append({'name': ex.get('summary') or name, 'code': int(code) if str(code).isdigit() else 200,
                        'status': resp.get('description') or '', '_postman_previewlanguage': 'json',
                        'header': [{'key': 'Content-Type', 'value': 'application/json'}],
                        'body': json.dumps(ex['value'], indent=2, ensure_ascii=False)})
    return out


def item_name(path, method, op):
    if op.get('summary'):
        return op['summary']
    short = path[len(PREFIX):].rstrip('/') or '/'
    return f'{method.upper()} {short}'


TOKEN_SAVE = {
    '/api/v1/auth/login/': [
        'const data = pm.response.json();',
        'if (pm.response.code === 200 && data.access) {',
        '    pm.collectionVariables.set("access_token", data.access);',
        '    pm.collectionVariables.set("refresh_token", data.refresh);',
        '    console.log("Logged in as " + (data.user && data.user.username) + " (" + (data.user && data.user.role) + ")");',
        '}',
    ],
    '/api/v1/auth/token/refresh/': [
        'const data = pm.response.json();',
        'if (pm.response.code === 200 && data.access) {',
        '    pm.collectionVariables.set("access_token", data.access);',
        '    if (data.refresh) pm.collectionVariables.set("refresh_token", data.refresh);',
        '}',
    ],
}
REFRESH_BODY = json.dumps({'refresh': '{{refresh_token}}'}, indent=2)

folders = OrderedDict()
count = 0
for path in sorted(p for p in spec['paths'] if p.startswith(PREFIX)):
    ops = spec['paths'][path]
    segment = path[len(PREFIX):].split('/')[0]
    folder = folders.setdefault(segment, [])
    for method in METHOD_ORDER:
        op = ops.get(method)
        if not op:
            continue
        req = build_request(path, method, op)
        if path == '/api/v1/auth/token/refresh/' and method == 'post':
            req['body'] = {'mode': 'raw', 'raw': REFRESH_BODY, 'options': {'raw': {'language': 'json'}}}
        item = OrderedDict(name=item_name(path, method, op), request=req)
        responses = build_responses(op)
        if responses:
            item['response'] = responses
        if path in TOKEN_SAVE and method == 'post':
            item['event'] = [{'listen': 'test', 'script': {'type': 'text/javascript', 'exec': TOKEN_SAVE[path]}}]
        folder.append(item)
        count += 1

# Auth first, then the new / most used modules, then the rest alphabetically
priority = ['auth', 'agent-data', 'capital', 'leads', 'customers', 'ase-leads', 'tasks', 'announcements']
ordered = [s for s in priority if s in folders] + sorted(s for s in folders if s not in priority)

description = """Eswari CRM API for the mobile app (all routes use /api/v1/).

GETTING STARTED
1. Set the collection variable `baseUrl` (default https://eswariconnects.com; use http://localhost:8000 for a local backend).
2. Run "Auth & Users > Log in" with an email or User ID and password. The access and refresh tokens are saved to the
   collection variables automatically, and every other request sends "Authorization: Bearer {{access_token}}".
3. When a request returns 401 (token expired), run "Auth & Users > ... token/refresh" and retry.

CONVENTIONS
- JSON in and out. Dates are yyyy-mm-dd, times ISO 8601 in India time (+05:30).
- Lists are paginated: {count, next, previous, results}. Use ?page= and ?page_size= (Capital: default 100, max 2000;
  Agent Data: default 50, max 200 and returns {results, count, page, total_pages, counts}).
- Optional query filters are listed on each request but switched off; tick the ones you need.
- Errors: 400 {"error": "..."} or field errors {"field": ["..."]}, 401 not logged in / token expired, 403 not allowed for this role, 404 not found.
- What a user sees depends on their role (admin, hr, manager, team_lead, employee, agent); the API applies this itself.

AGENT APP
Agents log in like everyone else (User ID such as ravi_agent_01). Then: Agent Data > companies (with services),
add records (entries POST / bulk-upload), track them (entries GET with ?stage=, stats), and Announcements.

Interactive docs on the server: {{baseUrl}}/api/docs/ (Swagger) and {{baseUrl}}/api/redoc/.
"""

collection = OrderedDict()
collection['info'] = {
    '_postman_id': 'dbf69bb8-88b1-42ed-973c-ccf782831a02',   # same id as before, so Postman updates the existing import
    'name': 'Eswari CRM API (v1)',
    'description': description,
    'schema': 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
}
collection['auth'] = {'type': 'bearer', 'bearer': [{'key': 'token', 'value': '{{access_token}}', 'type': 'string'}]}
collection['variable'] = [
    {'key': 'baseUrl', 'value': 'https://eswariconnects.com'},
    {'key': 'access_token', 'value': ''},
    {'key': 'refresh_token', 'value': ''},
]
collection['item'] = [{'name': FOLDER_NAMES.get(s, s.replace('-', ' ').title()), 'item': folders[s]} for s in ordered]

with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(collection, f, indent=2, ensure_ascii=False)
    f.write('\n')

print('requests:', count, '| folders:', len(ordered))
print('folders:', ', '.join(f"{FOLDER_NAMES.get(s, s)} ({len(folders[s])})" for s in ordered))
