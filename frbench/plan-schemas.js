const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    bundles: { type: 'integer' }, merge_trains: { type: 'integer' },
    never_cut_open: { type: 'integer' },
    hours_estimate: { type: 'string' },
    calendar: { type: 'string', description: 'which weekly window and about which date T1, T2, T3, F, P and the hand-over land, low and high case' },
    problems_resolved: { type: 'array', items: { type: 'object', properties: { ref: { type: 'string' }, how: { type: 'string' } }, required: ['ref', 'how'] } },
    reclassified: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, now_never_cut: { type: 'boolean' }, reason: { type: 'string' }, bundle: { type: 'string' } }, required: ['id', 'now_never_cut', 'reason', 'bundle'] } },
    summary: { type: 'string', description: 'the order of bundles in one paragraph, for the owner, plain words' },
    open_questions: { type: 'array', items: { type: 'string' } },
  },
  required: ['file', 'bundles', 'merge_trains', 'never_cut_open', 'hours_estimate', 'calendar', 'problems_resolved', 'reclassified', 'summary', 'open_questions'],
}
const CRITIC_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'needs-changes'] },
    problems: { type: 'array', items: { type: 'object', properties: { what: { type: 'string' }, evidence: { type: 'string' }, fix: { type: 'string' }, never_cut: { type: 'boolean' } }, required: ['what', 'evidence', 'fix', 'never_cut'] } },
    checked: { type: 'array', items: { type: 'string' } },
    estimate_view: { type: 'string' },
  },
  required: ['verdict', 'problems', 'checked', 'estimate_view'],
}

