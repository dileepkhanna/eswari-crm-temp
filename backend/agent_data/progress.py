"""
What happened to an agent's record after it was assigned.

Agents only see statuses and dates (never employee notes or lead details), so they
can follow each record: submitted -> assigned -> lead status -> task / loan file -> done.

  Eswari Group : Lead  -> tasks.Task          (Lead.converted_task_id, or Task.lead)
  ASE          : ASELead -> ASELeadTask       (ASELead.converted_task_id, or ASELeadTask.lead)
  Eswari Capital: CapitalLead; work continues as CapitalLoan / CapitalService files,
                  linked to the record by phone number (they have no link to the lead)

Everything is fetched in batches so a page of records costs a fixed number of queries.
"""
from .catalog import ASE_CODES, CAPITAL_CODES

# stage keys used by the frontend for colours
WAITING, REJECTED, LEAD, TASK, DONE, CLOSED, REMOVED = 'waiting', 'rejected', 'lead', 'task', 'done', 'closed', 'removed'

TASK_DONE = {'completed'}
TASK_CLOSED = {'rejected', 'cancelled'}
LEAD_CLOSED = {'not_interested'}
LOAN_DONE = {'disbursed', 'closed'}
LOAN_CLOSED = {'rejected'}
SERVICE_DONE = {'completed'}
SERVICE_CLOSED = {'cancelled', 'rejected'}


def _labels(model, field='status'):
    return dict(model._meta.get_field(field).choices or [])


def _iso(dt):
    return dt.isoformat() if dt else None


def _step(key, label, done, date=None, detail='', state='done'):
    return {'key': key, 'label': label, 'done': done, 'date': _iso(date), 'detail': detail, 'state': state if done else 'todo'}


def _fetch(queryset, field, values, fields):
    """queryset.filter(field__in=values).values(*fields), in chunks so long lists stay
    under the database's parameter limit."""
    values = [v for v in dict.fromkeys(values) if v is not None]
    out = []
    for i in range(0, len(values), 500):
        out += list(queryset.filter(**{f'{field}__in': values[i:i + 500]}).values(*fields))
    return out


def _merge_tasks(*lists):
    """Combine task rows fetched by id and by lead, without duplicates."""
    seen = {}
    for rows in lists:
        for t in rows:
            seen.setdefault(t['id'], t)
    return list(seen.values())


def _latest_by(items, key):
    """Map key -> newest item (items are dicts with updated_at)."""
    out = {}
    for it in items:
        k = it[key]
        if k is None:
            continue
        if k not in out or (it.get('updated_at') and it['updated_at'] > out[k]['updated_at']):
            out[k] = it
    return out


def build_progress(entries):
    """Return {entry_id: progress dict} for an iterable of AgentData (with target_company loaded)."""
    entries = list(entries)
    by_kind = {'eswari': [], 'ase': [], 'capital': []}
    for e in entries:
        if e.status == 'assigned' and e.lead_id:
            code = e.target_company.code
            kind = 'ase' if code in ASE_CODES else 'capital' if code in CAPITAL_CODES else 'eswari'
            by_kind[kind].append(e)

    leads, tasks, files = {}, {}, {}

    if by_kind['eswari']:
        from leads.models import Lead
        from tasks.models import Task
        ids = [e.lead_id for e in by_kind['eswari']]
        rows = _fetch(Lead.objects, 'id', ids, ('id', 'status', 'converted_task_id', 'converted_at', 'updated_at'))
        labels = _labels(Lead)
        for r in rows:
            r['status_label'] = labels.get(r['status'], r['status'])
            leads[('eswari', r['id'])] = r
        task_ids = [r['converted_task_id'] for r in rows if r['converted_task_id']]
        tfields = ('id', 'lead_id', 'status', 'created_at', 'updated_at')
        trows = _merge_tasks(_fetch(Task.objects, 'id', task_ids, tfields), _fetch(Task.objects, 'lead_id', ids, tfields))
        tlabels = _labels(Task)
        by_id = {t['id']: t for t in trows}
        by_lead = _latest_by(trows, 'lead_id')
        for r in rows:
            t = by_id.get(r['converted_task_id']) or by_lead.get(r['id'])
            if t:
                t['status_label'] = tlabels.get(t['status'], t['status'])
                tasks[('eswari', r['id'])] = t

    if by_kind['ase']:
        from ase_leads.models import ASELead, ASELeadTask
        ids = [e.lead_id for e in by_kind['ase']]
        rows = _fetch(ASELead.objects, 'id', ids, ('id', 'status', 'custom_status', 'converted_task_id', 'converted_at', 'updated_at'))
        labels = _labels(ASELead)
        for r in rows:
            r['status_label'] = (r['custom_status'] if r['status'] == 'custom' and r['custom_status'] else labels.get(r['status'], r['status']))
            leads[('ase', r['id'])] = r
        task_ids = [r['converted_task_id'] for r in rows if r['converted_task_id']]
        fields = ('id', 'lead_id', 'status', 'created_at', 'updated_at', 'completed_at')
        trows = _merge_tasks(_fetch(ASELeadTask.objects, 'id', task_ids, fields),
                             _fetch(ASELeadTask.objects.filter(is_disabled=False), 'lead_id', ids, fields))
        tlabels = _labels(ASELeadTask)
        by_id = {t['id']: t for t in trows}
        by_lead = _latest_by(trows, 'lead_id')
        for r in rows:
            t = by_id.get(r['converted_task_id']) or by_lead.get(r['id'])
            if t:
                t['status_label'] = tlabels.get(t['status'], t['status'])
                tasks[('ase', r['id'])] = t

    if by_kind['capital']:
        from capital.models import CapitalLead, CapitalLoan, CapitalService
        ids = [e.lead_id for e in by_kind['capital']]
        labels = _labels(CapitalLead)
        for r in _fetch(CapitalLead.objects, 'id', ids, ('id', 'status', 'updated_at')):
            r['status_label'] = labels.get(r['status'], r['status'])
            leads[('capital', r['id'])] = r
        company_ids = {e.target_company_id for e in by_kind['capital']}
        phones = [e.phone for e in by_kind['capital']]
        loan_status, loan_type = _labels(CapitalLoan), dict(CapitalLoan.LOAN_TYPE_CHOICES)
        for r in _fetch(CapitalLoan.objects.filter(company_id__in=company_ids), 'phone', phones, ('phone', 'loan_type', 'status', 'created_at', 'updated_at')):
            files.setdefault(r['phone'], []).append({
                'kind': 'loan', 'name': loan_type.get(r['loan_type'], str(r['loan_type']).replace('_', ' ').title()),
                'status': r['status'], 'status_label': loan_status.get(r['status'], r['status']),
                'created_at': r['created_at'], 'updated_at': r['updated_at'],
                'state': DONE if r['status'] in LOAN_DONE else CLOSED if r['status'] in LOAN_CLOSED else TASK,
            })
        svc_status, svc_type = _labels(CapitalService), _labels(CapitalService, 'service_type')
        for r in _fetch(CapitalService.objects.filter(company_id__in=company_ids), 'phone', phones, ('phone', 'service_type', 'status', 'created_at', 'updated_at')):
            files.setdefault(r['phone'], []).append({
                'kind': 'service', 'name': svc_type.get(r['service_type'], r['service_type']),
                'status': r['status'], 'status_label': svc_status.get(r['status'], r['status']),
                'created_at': r['created_at'], 'updated_at': r['updated_at'],
                'state': DONE if r['status'] in SERVICE_DONE else CLOSED if r['status'] in SERVICE_CLOSED else TASK,
            })

    result = {}
    for e in entries:
        code = e.target_company.code
        kind = 'ase' if code in ASE_CODES else 'capital' if code in CAPITAL_CODES else 'eswari'
        result[e.id] = _progress_for(e, kind, leads.get((kind, e.lead_id)), tasks.get((kind, e.lead_id)), files.get(e.phone, []))
    return result


def _progress_for(e, kind, lead, task, cap_files):
    steps = [_step('submitted', 'Submitted', True, e.created_at, e.target_company.name)]

    if e.status == 'new':
        steps.append(_step('assigned', 'Waiting for the admin to assign it', False))
        return {'stage': WAITING, 'label': 'Waiting for admin', 'steps': steps, 'lead': None, 'task': None, 'files': []}

    if e.status == 'rejected':
        steps.append(_step('rejected', 'Rejected by the admin', True, e.updated_at, e.reject_reason, state='closed'))
        return {'stage': REJECTED, 'label': 'Rejected', 'steps': steps, 'lead': None, 'task': None, 'files': []}

    who = e.assigned_to_name or 'an employee'
    steps.append(_step('assigned', f'Assigned to {who}', True, e.assigned_at, 'A lead was created for them'))

    if lead is None:
        steps.append(_step('lead', 'Lead removed by the team', True, None, 'The lead no longer exists in the CRM', state='closed'))
        return {'stage': REMOVED, 'label': 'Lead removed', 'steps': steps, 'lead': None, 'task': None, 'files': []}

    lead_out = {'status': lead['status'], 'status_label': lead['status_label'], 'updated_at': _iso(lead['updated_at'])}
    lead_closed = lead['status'] in LEAD_CLOSED
    steps.append(_step('lead', f"Lead status: {lead['status_label']}", True, lead['updated_at'],
                       'Last updated by the team', state='closed' if lead_closed and not task and not cap_files else 'done'))

    # ── Eswari Group / ASE: lead converts to a task ──
    if kind in ('eswari', 'ase'):
        if not task:
            steps.append(_step('task', 'Converted to a task', False))
            stage = CLOSED if lead_closed else LEAD
            return {'stage': stage, 'label': f"Lead · {lead['status_label']}", 'steps': steps, 'lead': lead_out, 'task': None, 'files': []}
        t_status = task['status']
        t_state = DONE if t_status in TASK_DONE else CLOSED if t_status in TASK_CLOSED else TASK
        steps.append(_step('task', 'Converted to a task', True, lead.get('converted_at') or task['created_at']))
        final_date = task.get('completed_at') or task['updated_at']
        if t_state == DONE:
            steps.append(_step('result', 'Task completed', True, final_date, state='done'))
        elif t_state == CLOSED:
            steps.append(_step('result', f"Task {task['status_label'].lower()}", True, final_date, state='closed'))
        else:
            steps.append(_step('result', f"Task status: {task['status_label']}", True, task['updated_at'], 'In progress', state='active'))
        task_out = {'status': t_status, 'status_label': task['status_label'], 'updated_at': _iso(task['updated_at'])}
        label = 'Completed' if t_state == DONE else f"Task · {task['status_label']}"
        return {'stage': t_state, 'label': label, 'steps': steps, 'lead': lead_out, 'task': task_out, 'files': []}

    # ── Eswari Capital: work continues as loan / service files ──
    if not cap_files:
        steps.append(_step('file', 'Loan or service file opened', False))
        stage = CLOSED if lead_closed else LEAD
        return {'stage': stage, 'label': f"Lead · {lead['status_label']}", 'steps': steps, 'lead': lead_out, 'task': None, 'files': []}
    cap_files.sort(key=lambda f: f['created_at'])
    for f in cap_files:
        kind_label = 'Loan' if f['kind'] == 'loan' else 'Service'
        state = {DONE: 'done', CLOSED: 'closed'}.get(f['state'], 'active')
        steps.append(_step('file', f"{kind_label}: {f['name']}", True, f['updated_at'], f"Status: {f['status_label']}", state=state))
    newest = max(cap_files, key=lambda f: f['updated_at'])
    if any(f['state'] == TASK for f in cap_files):
        stage = TASK
    elif any(f['state'] == DONE for f in cap_files):
        stage = DONE
    else:
        stage = CLOSED
    label = 'Completed' if stage == DONE else f"{newest['name']} · {newest['status_label']}"
    files_out = [{'kind': f['kind'], 'name': f['name'], 'status_label': f['status_label'], 'updated_at': _iso(f['updated_at'])} for f in cap_files]
    return {'stage': stage, 'label': label, 'steps': steps, 'lead': lead_out, 'task': None, 'files': files_out}


STAGE_ORDER = [WAITING, LEAD, TASK, DONE, CLOSED, REJECTED, REMOVED]
