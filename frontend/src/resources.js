// Config-driven CRUD screens. `opts` reads option lists from /api/meta; `ref` builds a select from meta lists.
const E = (k) => (m) => m.enums[k]
const co = (m) => m.companies.map((c) => [c.id, c.name])
const ct = (m) => m.contacts.map((c) => [c.id, c.full_name])
const us = (m) => m.users.map((u) => [u.id, u.full_name])
const dl = (m) => m.deals.map((d) => [d.id, d.title])
export const RESOURCES = {
  contacts: { title: 'Contacts', cols: [['Name', (r) => `${r.first_name} ${r.last_name}`], ['Email', 'email'], ['Company', 'company_name'], ['Status', 'status']],
    fields: [['first_name', 'First name'], ['last_name', 'Last name'], ['email', 'Email', 'email'], ['phone', 'Phone'], ['job_title', 'Job title'], ['company_id', 'Company', 'select', co], ['status', 'Status', 'select', E('contact_statuses')], ['city', 'City']] },
  companies: { title: 'Companies', cols: [['Name', 'name'], ['Industry', 'industry'], ['City', 'city'], ['Revenue', 'annual_revenue']],
    fields: [['name', 'Name'], ['industry', 'Industry'], ['website', 'Website'], ['phone', 'Phone'], ['email', 'Email', 'email'], ['city', 'City'], ['country', 'Country'], ['annual_revenue', 'Annual revenue', 'number'], ['employee_count', 'Employees', 'number']] },
  leads: { title: 'Leads', cols: [['Name', (r) => `${r.first_name} ${r.last_name}`], ['Company', 'company_name'], ['Source', 'source'], ['Status', 'status'], ['Priority', 'priority'], ['Value', 'estimated_value']],
    fields: [['first_name', 'First name'], ['last_name', 'Last name'], ['email', 'Email', 'email'], ['phone', 'Phone'], ['company_name', 'Company'], ['job_title', 'Job title'], ['source', 'Source', 'select', E('lead_sources')], ['status', 'Status', 'select', E('lead_statuses')], ['priority', 'Priority', 'select', E('priorities')], ['estimated_value', 'Estimated value', 'number'], ['assigned_to', 'Assigned to', 'select', us]] },
  deals: { title: 'Deals', stage: true, cols: [['Title', 'title'], ['Company', 'company_name'], ['Value', 'value'], ['Stage', 'stage'], ['Close date', 'expected_close_date']],
    fields: [['title', 'Title'], ['company_id', 'Company', 'select', co], ['contact_id', 'Contact', 'select', ct], ['owner_id', 'Owner', 'select', us], ['value', 'Value', 'number'], ['stage', 'Stage', 'select', E('deal_stages')], ['expected_close_date', 'Expected close', 'date']] },
  tasks: { title: 'Tasks', toggle: true, cols: [['Title', 'title'], ['Due', 'due_date'], ['Priority', 'priority'], ['Status', 'status']],
    fields: [['title', 'Title'], ['due_date', 'Due date', 'datetime-local'], ['priority', 'Priority', 'select', E('priorities')], ['status', 'Status', 'select', E('task_statuses')], ['assigned_to', 'Assigned to', 'select', us], ['contact_id', 'Contact', 'select', ct], ['company_id', 'Company', 'select', co], ['deal_id', 'Deal', 'select', dl], ['description', 'Description', 'textarea']] },
  activities: { title: 'Activities', cols: [['Type', 'activity_type'], ['Subject', 'subject'], ['Date', 'activity_date'], ['Outcome', 'outcome']],
    fields: [['activity_type', 'Type', 'select', E('activity_types')], ['subject', 'Subject'], ['activity_date', 'Date', 'datetime-local'], ['duration_minutes', 'Duration (min)', 'number'], ['outcome', 'Outcome'], ['contact_id', 'Contact', 'select', ct], ['company_id', 'Company', 'select', co], ['deal_id', 'Deal', 'select', dl], ['description', 'Description', 'textarea']] },
  notes: { title: 'Notes', cols: [['Title', 'title'], ['Content', 'content'], ['Pinned', (r) => (r.is_pinned ? 'Yes' : '')]],
    fields: [['title', 'Title'], ['is_pinned', 'Pinned', 'checkbox'], ['contact_id', 'Contact', 'select', ct], ['company_id', 'Company', 'select', co], ['deal_id', 'Deal', 'select', dl], ['content', 'Content', 'textarea']] },
}
