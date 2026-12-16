import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import {
  createSessionToken,
  hashPassword,
  loadSessionSecret,
  rotateSessionSecret,
  verifyPassword,
  verifySessionToken,
} from './auth.js'
import {
  createPool,
  ensureAdminLogin,
  initializeDatabase,
  loadDbConfig,
  printAdminLogin,
  runBootstrap,
  saveDbConfig,
} from './db.js'

const backendDir = path.dirname(fileURLToPath(import.meta.url))
const legacyUiPath = path.join(backendDir, 'public', 'index.html')
const app = express()
const DEAL_STAGES = ['New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost']
const STAGE_PROBABILITIES = { New: 20, Qualified: 40, Proposal: 60, Negotiation: 80, Won: 100, Lost: 0 }
const LEAD_SOURCES = ['Website', 'Referral', 'LinkedIn', 'Cold Outreach', 'Trade Show', 'Paid Ads', 'Partner']
const LEAD_STATUSES = ['New', 'Contacted', 'Qualified', 'Unqualified', 'Converted']
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent']
const TASK_STATUSES = ['Pending', 'In Progress', 'Completed']
const ACTIVITY_TYPES = ['Call', 'Meeting', 'Email', 'Demo', 'Follow-up']
const CONTACT_STATUSES = ['Active', 'Inactive', 'VIP']
const USER_ROLES = ['Admin', 'Sales Manager', 'Account Executive', 'SDR']
const HEALTH_TABLES = ['users', 'companies', 'contacts', 'deals', 'leads', 'tasks', 'activities', 'notes']

app.use(express.json({ limit: '1mb' }))

let dbConfig
let pool
let sessionSecret = crypto.randomBytes(48).toString('hex')
const sessionCookie = 'nexuscrm_admin_session'
const SESSION_TTL_SECONDS = 8 * 60 * 60
const loginAttempts = new Map()

const cleanString = (value, maxLength) => {
  if (value === undefined || value === null) return null
  const cleaned = String(value).trim()
  return cleaned ? (maxLength ? cleaned.slice(0, maxLength) : cleaned) : null
}

const toInt = (value, fallback = null) => {
  if (value === undefined || value === null || value === '') return fallback
  const result = Number.parseInt(value, 10)
  return Number.isFinite(result) ? result : fallback
}

const toFloat = (value, fallback = 0) => {
  if (value === undefined || value === null || value === '') return fallback
  const result = Number.parseFloat(value)
  return Number.isFinite(result) ? result : fallback
}

const validEmail = (email) => typeof email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
const isOneOf = (value, allowed, fallback) => allowed.includes(value) ? value : fallback
const asBool = (value) => value === true || value === 1 || value === '1' || value === 'true'
const datetimeSql = (date = new Date()) => {
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
const dateSql = (date) => datetimeSql(date).slice(0, 10)
const parseDate = (value, fallback = null) => {
  if (!value) return fallback
  const match = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/)
  if (!match) return fallback
  const date = new Date(`${match[1]}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== match[1] ? fallback : match[1]
}
const parseDatetime = (value, fallback = null) => {
  if (!value) return fallback
  const normalized = String(value).trim().replace('T', ' ')
  const match = normalized.match(/^(\d{4}-\d{2}-\d{2})[ ](\d{2}:\d{2})(?::(\d{2}))?$/)
  if (!match) {
    const dateOnly = parseDate(value)
    return dateOnly ? `${dateOnly} 00:00:00` : fallback
  }
  const date = new Date(`${match[1]}T${match[2]}:${match[3] || '00'}Z`)
  return Number.isNaN(date.getTime()) ? fallback : `${match[1]} ${match[2]}:${match[3] || '00'}`
}

const route = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
const query = async (sql, params = [], executor = pool) => {
  const [rows] = await executor.execute(sql, params)
  return rows
}
const pagination = (req) => {
  const page = Math.max(1, toInt(req.query.page, 1))
  const perPage = Math.min(100, Math.max(5, toInt(req.query.per_page, 15)))
  return { page, perPage, offset: (page - 1) * perPage }
}
const sendNotFound = (res, message) => res.status(404).json({ ok: false, error: message })
const close = async (connection) => {
  if (connection) connection.release()
}

function getSessionUser(req) {
  const cookie = (req.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookie}=`))
  if (!cookie) return null
  return verifySessionToken(decodeURIComponent(cookie.slice(sessionCookie.length + 1)), sessionSecret)
}

function trackLoginFailure(key) {
  const now = Date.now()
  for (const [entry, state] of loginAttempts) {
    if (state.resetAt <= now) loginAttempts.delete(entry)
  }
  const state = loginAttempts.get(key) || { count: 0, resetAt: now + 15 * 60 * 1000 }
  state.count += 1
  loginAttempts.set(key, state)
  return state
}

app.post('/api/auth/login', route(async (req, res) => {
  const email = cleanString(req.body?.email, 160)
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  if (!email || !password || password.length > 256) {
    return res.status(400).json({ ok: false, error: 'Email and password are required.' })
  }
  const key = `${req.ip}:${email.toLowerCase()}`
  const attempt = loginAttempts.get(key)
  if (attempt && attempt.count >= 5 && attempt.resetAt > Date.now()) {
    return res.status(429).json({ ok: false, error: 'Too many sign-in attempts. Try again in 15 minutes.' })
  }

  const [user] = await query(
    'SELECT id, email, full_name, role, is_active, password_hash FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1',
    [email],
  )
  const valid = user && user.role === 'Admin' && user.is_active && await verifyPassword(password, user.password_hash)
  if (!valid) {
    trackLoginFailure(key)
    return res.status(401).json({ ok: false, error: 'Invalid admin email or password.' })
  }

  loginAttempts.delete(key)
  const publicUser = { id: user.id, email: user.email, full_name: user.full_name, role: user.role }
  const token = createSessionToken(publicUser, sessionSecret, Date.now(), SESSION_TTL_SECONDS)
  res.cookie(sessionCookie, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_SECONDS * 1000,
    path: '/',
  })
  return res.json({ ok: true, user: publicUser })
}))

app.get('/api/auth/session', route(async (req, res) => {
  const sessionUser = getSessionUser(req)
  if (!sessionUser) return res.json({ ok: true, authenticated: false })
  const [user] = await query('SELECT id, email, full_name, role, is_active FROM users WHERE id = ?', [sessionUser.id])
  if (!user || user.role !== 'Admin' || !user.is_active) {
    res.clearCookie(sessionCookie, { httpOnly: true, sameSite: 'strict', path: '/' })
    return res.json({ ok: true, authenticated: false })
  }
  return res.json({
    ok: true,
    authenticated: true,
    user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role },
  })
}))

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(sessionCookie, { httpOnly: true, sameSite: 'strict', path: '/' })
  return res.json({ ok: true })
})

app.use('/api', route(async (req, res, next) => {
  if (req.path.startsWith('/auth/')) return next()
  const user = getSessionUser(req)
  if (!user) return res.status(401).json({ ok: false, error: 'Admin sign-in is required.' })
  const [activeUser] = await query('SELECT role, is_active FROM users WHERE id = ?', [user.id])
  if (!activeUser || activeUser.role !== 'Admin' || !activeUser.is_active) {
    res.clearCookie(sessionCookie, { httpOnly: true, sameSite: 'strict', path: '/' })
    return res.status(401).json({ ok: false, error: 'Admin sign-in is required.' })
  }
  req.admin = user
  return next()
}))

app.get('/', route(async (_req, res) => {
  res.sendFile(legacyUiPath)
}))

app.get('/api/health', route(async (_req, res) => {
  let connection
  try {
    connection = await pool.getConnection()
    const [info] = await query('SELECT VERSION() AS version, DATABASE() AS db_name', [], connection)
    const counts = {}
    for (const table of HEALTH_TABLES) {
      const [row] = await query(`SELECT COUNT(*) AS cnt FROM \`${table}\``, [], connection)
      counts[table] = row.cnt
    }
    return res.json({
      ok: true,
      status: 'connected',
      host: dbConfig.host,
      port: dbConfig.port,
      database: info.db_name,
      mysql_version: info.version,
      counts,
      server_time: datetimeSql(),
    })
  } catch (error) {
    return res.status(503).json({
      ok: false,
      status: 'disconnected',
      host: dbConfig.host,
      port: dbConfig.port,
      database: dbConfig.database,
      error: error.message,
    })
  } finally {
    await close(connection)
  }
}))

app.get('/api/meta', route(async (_req, res) => {
  const [users, companies, contacts, deals, settings] = await Promise.all([
    query('SELECT id, full_name, email, role, avatar_color, is_active FROM users ORDER BY full_name ASC'),
    query('SELECT id, name, industry FROM companies ORDER BY name ASC'),
    query(
      "SELECT c.id, CONCAT(c.first_name, ' ', c.last_name) AS full_name, c.email, c.company_id, co.name AS company_name " +
      'FROM contacts c LEFT JOIN companies co ON c.company_id = co.id ORDER BY c.first_name ASC, c.last_name ASC',
    ),
    query('SELECT id, title, stage, value, company_id, contact_id FROM deals ORDER BY created_at DESC'),
    query("SELECT setting_key, setting_value FROM crm_settings WHERE setting_key != 'auth_admin_setup_complete'"),
  ])
  return res.json({
    ok: true,
    users,
    companies,
    contacts,
    deals,
    settings: Object.fromEntries(settings.map((row) => [row.setting_key, row.setting_value])),
    enums: {
      deal_stages: DEAL_STAGES,
      lead_sources: LEAD_SOURCES,
      lead_statuses: LEAD_STATUSES,
      priorities: PRIORITIES,
      task_statuses: TASK_STATUSES,
      activity_types: ACTIVITY_TYPES,
      contact_statuses: CONTACT_STATUSES,
      user_roles: USER_ROLES,
    },
  })
}))

app.get('/api/search', route(async (req, res) => {
  const term = cleanString(req.query.q, 100)
  if (!term || term.length < 2) return res.json({ ok: true, results: [] })
  const like = `%${term}%`
  const results = []
  const [contacts, companies, leads, deals] = await Promise.all([
    query(
      'SELECT id, CONCAT(first_name, ?, last_name) AS title, email AS subtitle FROM contacts ' +
      'WHERE first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR job_title LIKE ? LIMIT 5',
      [' ', like, like, like, like],
    ),
    query(
      'SELECT id, name AS title, industry AS subtitle FROM companies WHERE name LIKE ? OR industry LIKE ? OR city LIKE ? LIMIT 5',
      [like, like, like],
    ),
    query(
      "SELECT id, CONCAT(first_name, ?, last_name) AS title, CONCAT(COALESCE(company_name, ''), ?, status) AS subtitle " +
      'FROM leads WHERE first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR company_name LIKE ? LIMIT 5',
      [' ', ' • ', like, like, like, like],
    ),
    query(
      "SELECT id, title, CONCAT(stage, ?, '$', FORMAT(value, 0)) AS subtitle FROM deals " +
      'WHERE title LIKE ? OR description LIKE ? LIMIT 5',
      [' • ', like, like],
    ),
  ])
  results.push(...contacts.map((row) => ({ ...row, type: 'contact' })))
  results.push(...companies.map((row) => ({ ...row, type: 'company' })))
  results.push(...leads.map((row) => ({ ...row, type: 'lead' })))
  results.push(...deals.map((row) => ({ ...row, type: 'deal' })))
  return res.json({ ok: true, results })
}))

app.route('/api/settings')
  .get(route(async (_req, res) => {
    const settings = await query("SELECT setting_key, setting_value FROM crm_settings WHERE setting_key != 'auth_admin_setup_complete'")
    return res.json({ ok: true, settings: Object.fromEntries(settings.map((row) => [row.setting_key, row.setting_value])) })
  }))
  .put(route(async (req, res) => {
    const allowed = new Set(['workspace_name', 'currency_symbol', 'bi_refresh_seconds', 'fiscal_year_start', 'default_owner_id'])
    const connection = await pool.getConnection()
    try {
      await connection.beginTransaction()
      for (const [key, value] of Object.entries(req.body || {})) {
        if (!allowed.has(key) || value === null || value === undefined) continue
        await query(
          'INSERT INTO crm_settings (setting_key, setting_value) VALUES (?, ?) ' +
          'ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
          [key, String(value).trim().slice(0, 120)],
          connection,
        )
      }
      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
    const settings = await query("SELECT setting_key, setting_value FROM crm_settings WHERE setting_key != 'auth_admin_setup_complete'")
    return res.json({ ok: true, settings: Object.fromEntries(settings.map((row) => [row.setting_key, row.setting_value])) })
  }))

app.post('/api/settings/reseed', route(async (_req, res) => {
  const message = await initializeDatabase(dbConfig, true)
  const credentials = await ensureAdminLogin(dbConfig)
  printAdminLogin(credentials)
  sessionSecret = await rotateSessionSecret()
  res.clearCookie(sessionCookie, { httpOnly: true, sameSite: 'strict', path: '/' })
  return res.json({
    ok: true,
    message: credentials ? `${message} New admin credentials were printed in the backend terminal.` : message,
  })
}))

app.post('/api/users', route(async (req, res) => {
  const fullName = cleanString(req.body?.full_name, 120)
  const email = cleanString(req.body?.email, 160)
  const role = isOneOf(cleanString(req.body?.role, 40), USER_ROLES, 'Account Executive')
  const password = String(req.body?.password || 'Welcome@123')
  const avatarColor = cleanString(req.body?.avatar_color, 20) || '#4f46e5'
  if (!fullName) return res.status(400).json({ ok: false, error: 'Full name is required.' })
  if (!validEmail(email)) return res.status(400).json({ ok: false, error: 'A valid email address is required.' })

  const passwordHash = await hashPassword(password)
  const result = await query(
    'INSERT INTO users (full_name, email, password_hash, role, avatar_color, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    [fullName, email.toLowerCase(), passwordHash, role, avatarColor],
  )
  return res.status(201).json({ ok: true, id: result.insertId, message: 'Team member added successfully.' })
}))

app.patch('/api/users/:user_id/toggle', route(async (req, res) => {
  const userId = toInt(req.params.user_id)
  const [user] = await query('SELECT id, role, is_active FROM users WHERE id = ?', [userId])
  if (!user) return sendNotFound(res, 'User not found.')
  if (user.role === 'Admin' && user.is_active) {
    const [remainingAdmins] = await query(
      "SELECT COUNT(*) AS count FROM users WHERE role = 'Admin' AND is_active = 1 AND id != ?",
      [userId],
    )
    if (!Number(remainingAdmins.count)) {
      return res.status(400).json({ ok: false, error: 'At least one active admin account must remain.' })
    }
  }
  const isActive = user.is_active ? 0 : 1
  await query('UPDATE users SET is_active = ? WHERE id = ?', [isActive, userId])
  return res.json({ ok: true, is_active: isActive })
}))

app.get('/api/dashboard', route(async (_req, res) => {
  const [
    [contacts],
    [companies],
    [activeLeads],
    [deals],
    [pipelineValue],
    [wonRevenue],
    [pendingTasks],
    [overdueTasks],
    stageRows,
    monthlyPerformance,
    recentActivities,
    recentContacts,
    upcomingTasks,
    recentDeals,
  ] = await Promise.all([
    query('SELECT COUNT(*) AS cnt FROM contacts'),
    query('SELECT COUNT(*) AS cnt FROM companies'),
    query("SELECT COUNT(*) AS cnt FROM leads WHERE status NOT IN ('Converted', 'Unqualified')"),
    query('SELECT COUNT(*) AS cnt FROM deals'),
    query("SELECT COALESCE(SUM(value), 0) AS total FROM deals WHERE stage NOT IN ('Won', 'Lost')"),
    query("SELECT COALESCE(SUM(value), 0) AS total FROM deals WHERE stage = 'Won'"),
    query("SELECT COUNT(*) AS cnt FROM tasks WHERE status != 'Completed'"),
    query("SELECT COUNT(*) AS cnt FROM tasks WHERE status != 'Completed' AND due_date < NOW()"),
    query('SELECT stage, COUNT(*) AS deal_count, COALESCE(SUM(value), 0) AS total_value FROM deals GROUP BY stage'),
    query(
      "SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, DATE_FORMAT(created_at, '%b %Y') AS label, " +
      "COUNT(*) AS deals_created, COALESCE(SUM(CASE WHEN stage = 'Won' THEN value ELSE 0 END), 0) AS won_revenue, " +
      "COALESCE(SUM(value), 0) AS pipeline_added FROM deals " +
      'WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH) GROUP BY ym, label ORDER BY ym ASC',
    ),
    query(
      "SELECT a.*, CONCAT(c.first_name, ' ', c.last_name) AS contact_name, co.name AS company_name, " +
      'd.title AS deal_title, u.full_name AS user_name FROM activities a ' +
      'LEFT JOIN contacts c ON a.contact_id = c.id LEFT JOIN companies co ON a.company_id = co.id ' +
      'LEFT JOIN deals d ON a.deal_id = d.id LEFT JOIN users u ON a.user_id = u.id ' +
      'ORDER BY a.activity_date DESC LIMIT 6',
    ),
    query(
      'SELECT c.*, co.name AS company_name FROM contacts c LEFT JOIN companies co ON c.company_id = co.id ' +
      'ORDER BY c.created_at DESC LIMIT 5',
    ),
    query(
      "SELECT t.*, CONCAT(c.first_name, ' ', c.last_name) AS contact_name, d.title AS deal_title, " +
      'u.full_name AS assignee_name, (t.status != \'Completed\' AND t.due_date < NOW()) AS is_overdue ' +
      'FROM tasks t LEFT JOIN contacts c ON t.contact_id = c.id LEFT JOIN deals d ON t.deal_id = d.id ' +
      'LEFT JOIN users u ON t.assigned_to = u.id WHERE t.status != \'Completed\' ORDER BY t.due_date ASC LIMIT 6',
    ),
    query(
      "SELECT d.*, co.name AS company_name, CONCAT(c.first_name, ' ', c.last_name) AS contact_name " +
      'FROM deals d LEFT JOIN companies co ON d.company_id = co.id LEFT JOIN contacts c ON d.contact_id = c.id ' +
      'ORDER BY d.created_at DESC LIMIT 6',
    ),
  ])
  const stages = Object.fromEntries(stageRows.map((row) => [row.stage, row]))
  return res.json({
    ok: true,
    kpis: {
      total_contacts: contacts.cnt,
      total_companies: companies.cnt,
      active_leads: activeLeads.cnt,
      total_deals: deals.cnt,
      total_pipeline_value: Number(pipelineValue.total),
      won_revenue: Number(wonRevenue.total),
      pending_tasks: pendingTasks.cnt,
      overdue_tasks: overdueTasks.cnt,
    },
    pipeline_overview: DEAL_STAGES.map((stage) => {
      const row = stages[stage] || { deal_count: 0, total_value: 0 }
      return { stage, deal_count: Number(row.deal_count), total_value: Number(row.total_value) }
    }),
    monthly_performance: monthlyPerformance,
    recent_activities: recentActivities,
    recent_contacts: recentContacts,
    upcoming_tasks: upcomingTasks,
    recent_deals: recentDeals,
  })
}))

app.route('/api/contacts')
  .get(route(async (req, res) => {
    const { page, perPage, offset } = pagination(req)
    const term = cleanString(req.query.q, 100)
    const companyId = toInt(req.query.company_id)
    const status = cleanString(req.query.status, 20)
    const sortColumns = {
      created_at: 'c.created_at',
      name: 'c.first_name',
      company: 'co.name',
      status: 'c.status',
    }
    const sortColumn = sortColumns[req.query.sort_by] || sortColumns.created_at
    const sortDirection = String(req.query.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC'
    const clauses = ['1=1']
    const params = []
    if (term) {
      clauses.push('(c.first_name LIKE ? OR c.last_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? OR c.job_title LIKE ? OR co.name LIKE ?)')
      params.push(...Array(6).fill(`%${term}%`))
    }
    if (companyId) {
      clauses.push('c.company_id = ?')
      params.push(companyId)
    }
    if (CONTACT_STATUSES.includes(status)) {
      clauses.push('c.status = ?')
      params.push(status)
    }
    const where = clauses.join(' AND ')
    const [count] = await query(
      `SELECT COUNT(*) AS total FROM contacts c LEFT JOIN companies co ON c.company_id = co.id WHERE ${where}`,
      params,
    )
    const items = await query(
      `SELECT c.*, co.name AS company_name, u.full_name AS owner_name FROM contacts c ` +
      `LEFT JOIN companies co ON c.company_id = co.id LEFT JOIN users u ON c.owner_id = u.id ` +
      `WHERE ${where} ORDER BY ${sortColumn} ${sortDirection} LIMIT ? OFFSET ?`,
      [...params, perPage, offset],
    )
    return res.json({ ok: true, items, total: Number(count.total), page, per_page: perPage })
  }))
  .post(route(async (req, res) => {
    const data = req.body || {}
    const firstName = cleanString(data.first_name, 80)
    const lastName = cleanString(data.last_name, 80)
    const email = cleanString(data.email, 160)
    if (!firstName || !lastName) return res.status(400).json({ ok: false, error: 'First name and last name are required.' })
    if (!validEmail(email)) return res.status(400).json({ ok: false, error: 'A valid email address is required.' })
    const fields = [
      firstName,
      lastName,
      email.toLowerCase(),
      cleanString(data.phone, 40),
      cleanString(data.job_title, 120),
      toInt(data.company_id),
      cleanString(data.address, 255),
      cleanString(data.city, 100),
      isOneOf(cleanString(data.status, 20), CONTACT_STATUSES, 'Active'),
      cleanString(data.notes),
      toInt(data.owner_id, 1),
    ]
    const result = await query(
      'INSERT INTO contacts (first_name, last_name, email, phone, job_title, company_id, address, city, status, notes, owner_id) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      fields,
    )
    return res.status(201).json({ ok: true, id: result.insertId, message: 'Contact created successfully.' })
  }))

app.route('/api/contacts/:contact_id')
  .get(route(async (req, res) => {
    const contactId = toInt(req.params.contact_id)
    const [contact] = await query(
      'SELECT c.*, co.name AS company_name, co.industry AS company_industry, u.full_name AS owner_name ' +
      'FROM contacts c LEFT JOIN companies co ON c.company_id = co.id LEFT JOIN users u ON c.owner_id = u.id WHERE c.id = ?',
      [contactId],
    )
    if (!contact) return sendNotFound(res, 'Contact not found.')
    const [deals, tasks, activities, notes] = await Promise.all([
      query('SELECT d.*, co.name AS company_name FROM deals d LEFT JOIN companies co ON d.company_id = co.id WHERE d.contact_id = ? ORDER BY d.created_at DESC', [contactId]),
      query('SELECT t.*, u.full_name AS assignee_name FROM tasks t LEFT JOIN users u ON t.assigned_to = u.id WHERE t.contact_id = ? ORDER BY t.due_date ASC', [contactId]),
      query('SELECT a.*, u.full_name AS user_name FROM activities a LEFT JOIN users u ON a.user_id = u.id WHERE a.contact_id = ? ORDER BY a.activity_date DESC', [contactId]),
      query('SELECT n.*, u.full_name AS user_name FROM notes n LEFT JOIN users u ON n.user_id = u.id WHERE n.contact_id = ? ORDER BY n.is_pinned DESC, n.created_at DESC', [contactId]),
    ])
    return res.json({ ok: true, contact, deals, tasks, activities, notes })
  }))
  .put(route(async (req, res) => {
    const data = req.body || {}
    const firstName = cleanString(data.first_name, 80)
    const lastName = cleanString(data.last_name, 80)
    const email = cleanString(data.email, 160)
    if (!firstName || !lastName) return res.status(400).json({ ok: false, error: 'First name and last name are required.' })
    if (!validEmail(email)) return res.status(400).json({ ok: false, error: 'A valid email address is required.' })
    const contactId = toInt(req.params.contact_id)
    const [duplicate] = await query('SELECT id FROM contacts WHERE LOWER(email) = LOWER(?) AND id != ?', [email, contactId])
    if (duplicate) return res.status(409).json({ ok: false, error: `Another contact already uses '${email}'.` })
    await query(
      'UPDATE contacts SET first_name=?, last_name=?, email=?, phone=?, job_title=?, company_id=?, address=?, city=?, status=?, notes=?, owner_id=? WHERE id=?',
      [
        firstName,
        lastName,
        email.toLowerCase(),
        cleanString(data.phone, 40),
        cleanString(data.job_title, 120),
        toInt(data.company_id),
        cleanString(data.address, 255),
        cleanString(data.city, 100),
        isOneOf(cleanString(data.status, 20), CONTACT_STATUSES, 'Active'),
        cleanString(data.notes),
        toInt(data.owner_id, 1),
        contactId,
      ],
    )
    return res.json({ ok: true, message: 'Contact updated successfully.' })
  }))
  .delete(route(async (req, res) => {
    const result = await query('DELETE FROM contacts WHERE id = ?', [toInt(req.params.contact_id)])
    if (!result.affectedRows) return sendNotFound(res, 'Contact not found.')
    return res.json({ ok: true, message: 'Contact deleted successfully.' })
  }))

app.route('/api/companies')
  .get(route(async (req, res) => {
    const { page, perPage, offset } = pagination(req)
    const term = cleanString(req.query.q, 100)
    const industry = cleanString(req.query.industry, 100)
    const sortColumns = {
      created_at: 'co.created_at',
      name: 'co.name',
      industry: 'co.industry',
      annual_revenue: 'co.annual_revenue',
      contact_count: 'contact_count',
    }
    const sortColumn = sortColumns[req.query.sort_by] || sortColumns.created_at
    const sortDirection = String(req.query.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC'
    const clauses = ['1=1']
    const params = []
    if (term) {
      clauses.push('(co.name LIKE ? OR co.industry LIKE ? OR co.city LIKE ? OR co.email LIKE ?)')
      params.push(...Array(4).fill(`%${term}%`))
    }
    if (industry) {
      clauses.push('co.industry = ?')
      params.push(industry)
    }
    const where = clauses.join(' AND ')
    const [count] = await query(`SELECT COUNT(*) AS total FROM companies co WHERE ${where}`, params)
    const items = await query(
      'SELECT co.*, u.full_name AS owner_name, (SELECT COUNT(*) FROM contacts c WHERE c.company_id = co.id) AS contact_count, ' +
      '(SELECT COUNT(*) FROM deals d WHERE d.company_id = co.id) AS deal_count, ' +
      "(SELECT COALESCE(SUM(d.value), 0) FROM deals d WHERE d.company_id = co.id AND d.stage = 'Won') AS won_value " +
      'FROM companies co LEFT JOIN users u ON co.owner_id = u.id ' +
      `WHERE ${where} ORDER BY ${sortColumn} ${sortDirection} LIMIT ? OFFSET ?`,
      [...params, perPage, offset],
    )
    const industries = (await query('SELECT DISTINCT industry FROM companies WHERE industry IS NOT NULL ORDER BY industry ASC'))
      .map((row) => row.industry)
    return res.json({ ok: true, items, total: Number(count.total), page, per_page: perPage, industries })
  }))
  .post(route(async (req, res) => {
    const data = req.body || {}
    const name = cleanString(data.name, 160)
    const email = cleanString(data.email, 160)
    if (!name) return res.status(400).json({ ok: false, error: 'Company name is required.' })
    if (email && !validEmail(email)) return res.status(400).json({ ok: false, error: 'Invalid company email format.' })
    const result = await query(
      'INSERT INTO companies (name, industry, website, phone, email, address, city, country, annual_revenue, employee_count, description, owner_id) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        name,
        cleanString(data.industry, 100) || 'Technology',
        cleanString(data.website, 255),
        cleanString(data.phone, 40),
        email,
        cleanString(data.address, 255),
        cleanString(data.city, 100),
        cleanString(data.country, 100) || 'United States',
        Math.max(0, toFloat(data.annual_revenue)),
        Math.max(0, toInt(data.employee_count, 0)),
        cleanString(data.description),
        toInt(data.owner_id, 1),
      ],
    )
    return res.status(201).json({ ok: true, id: result.insertId, message: 'Company created successfully.' })
  }))

app.route('/api/companies/:company_id')
  .get(route(async (req, res) => {
    const companyId = toInt(req.params.company_id)
    const [company] = await query(
      'SELECT co.*, u.full_name AS owner_name FROM companies co LEFT JOIN users u ON co.owner_id = u.id WHERE co.id = ?',
      [companyId],
    )
    if (!company) return sendNotFound(res, 'Company not found.')
    const [contacts, deals, activities, notes] = await Promise.all([
      query('SELECT * FROM contacts WHERE company_id = ? ORDER BY first_name ASC', [companyId]),
      query('SELECT d.*, CONCAT(c.first_name, ?, c.last_name) AS contact_name FROM deals d LEFT JOIN contacts c ON d.contact_id = c.id WHERE d.company_id = ? ORDER BY d.created_at DESC', [' ', companyId]),
      query('SELECT a.*, u.full_name AS user_name FROM activities a LEFT JOIN users u ON a.user_id = u.id WHERE a.company_id = ? ORDER BY a.activity_date DESC', [companyId]),
      query('SELECT n.*, u.full_name AS user_name FROM notes n LEFT JOIN users u ON n.user_id = u.id WHERE n.company_id = ? ORDER BY n.is_pinned DESC, n.created_at DESC', [companyId]),
    ])
    return res.json({ ok: true, company, contacts, deals, activities, notes })
  }))
  .put(route(async (req, res) => {
    const data = req.body || {}
    const name = cleanString(data.name, 160)
    const email = cleanString(data.email, 160)
    if (!name) return res.status(400).json({ ok: false, error: 'Company name is required.' })
    if (email && !validEmail(email)) return res.status(400).json({ ok: false, error: 'Invalid company email format.' })
    await query(
      'UPDATE companies SET name=?, industry=?, website=?, phone=?, email=?, address=?, city=?, country=?, ' +
      'annual_revenue=?, employee_count=?, description=?, owner_id=? WHERE id=?',
      [
        name,
        cleanString(data.industry, 100) || 'Technology',
        cleanString(data.website, 255),
        cleanString(data.phone, 40),
        email,
        cleanString(data.address, 255),
        cleanString(data.city, 100),
        cleanString(data.country, 100) || 'United States',
        Math.max(0, toFloat(data.annual_revenue)),
        Math.max(0, toInt(data.employee_count, 0)),
        cleanString(data.description),
        toInt(data.owner_id, 1),
        toInt(req.params.company_id),
      ],
    )
    return res.json({ ok: true, message: 'Company updated successfully.' })
  }))
  .delete(route(async (req, res) => {
    const result = await query('DELETE FROM companies WHERE id = ?', [toInt(req.params.company_id)])
    if (!result.affectedRows) return sendNotFound(res, 'Company not found.')
    return res.json({ ok: true, message: 'Company deleted successfully.' })
  }))

app.route('/api/leads')
  .get(route(async (req, res) => {
    const { page, perPage, offset } = pagination(req)
    const term = cleanString(req.query.q, 100)
    const status = cleanString(req.query.status, 30)
    const source = cleanString(req.query.source, 40)
    const priority = cleanString(req.query.priority, 20)
    const sortColumns = {
      created_at: 'l.created_at',
      name: 'l.first_name',
      estimated_value: 'l.estimated_value',
      priority: "FIELD(l.priority, 'Urgent', 'High', 'Medium', 'Low')",
      status: 'l.status',
    }
    const sortColumn = sortColumns[req.query.sort_by] || sortColumns.created_at
    const sortDirection = String(req.query.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC'
    const clauses = ['1=1']
    const params = []
    if (term) {
      clauses.push('(l.first_name LIKE ? OR l.last_name LIKE ? OR l.email LIKE ? OR l.company_name LIKE ? OR l.job_title LIKE ?)')
      params.push(...Array(5).fill(`%${term}%`))
    }
    if (LEAD_STATUSES.includes(status)) {
      clauses.push('l.status = ?')
      params.push(status)
    }
    if (LEAD_SOURCES.includes(source)) {
      clauses.push('l.source = ?')
      params.push(source)
    }
    if (PRIORITIES.includes(priority)) {
      clauses.push('l.priority = ?')
      params.push(priority)
    }
    const where = clauses.join(' AND ')
    const [count] = await query(`SELECT COUNT(*) AS total FROM leads l WHERE ${where}`, params)
    const items = await query(
      `SELECT l.*, u.full_name AS assignee_name FROM leads l LEFT JOIN users u ON l.assigned_to = u.id ` +
      `WHERE ${where} ORDER BY ${sortColumn} ${sortDirection} LIMIT ? OFFSET ?`,
      [...params, perPage, offset],
    )
    return res.json({ ok: true, items, total: Number(count.total), page, per_page: perPage })
  }))
  .post(route(async (req, res) => {
    const data = req.body || {}
    const firstName = cleanString(data.first_name, 80)
    const lastName = cleanString(data.last_name, 80)
    const email = cleanString(data.email, 160)
    if (!firstName || !lastName) return res.status(400).json({ ok: false, error: 'First name and last name are required.' })
    if (!validEmail(email)) return res.status(400).json({ ok: false, error: 'A valid email address is required.' })
    const result = await query(
      'INSERT INTO leads (first_name, last_name, email, phone, company_name, job_title, source, status, priority, estimated_value, assigned_to, notes) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        firstName,
        lastName,
        email.toLowerCase(),
        cleanString(data.phone, 40),
        cleanString(data.company_name, 160),
        cleanString(data.job_title, 120),
        isOneOf(cleanString(data.source, 40), LEAD_SOURCES, 'Website'),
        isOneOf(cleanString(data.status, 30), LEAD_STATUSES, 'New'),
        isOneOf(cleanString(data.priority, 20), PRIORITIES, 'Medium'),
        Math.max(0, toFloat(data.estimated_value)),
        toInt(data.assigned_to, 1),
        cleanString(data.notes),
      ],
    )
    return res.status(201).json({ ok: true, id: result.insertId, message: 'Lead created successfully.' })
  }))

app.route('/api/leads/:lead_id')
  .put(route(async (req, res) => {
    const data = req.body || {}
    const firstName = cleanString(data.first_name, 80)
    const lastName = cleanString(data.last_name, 80)
    const email = cleanString(data.email, 160)
    if (!firstName || !lastName) return res.status(400).json({ ok: false, error: 'First name and last name are required.' })
    if (!validEmail(email)) return res.status(400).json({ ok: false, error: 'A valid email address is required.' })
    const leadId = toInt(req.params.lead_id)
    const [duplicate] = await query('SELECT id FROM leads WHERE LOWER(email) = LOWER(?) AND id != ?', [email, leadId])
    if (duplicate) return res.status(409).json({ ok: false, error: `Another lead already uses '${email}'.` })
    await query(
      'UPDATE leads SET first_name=?, last_name=?, email=?, phone=?, company_name=?, job_title=?, source=?, status=?, priority=?, estimated_value=?, assigned_to=?, notes=? WHERE id=?',
      [
        firstName,
        lastName,
        email.toLowerCase(),
        cleanString(data.phone, 40),
        cleanString(data.company_name, 160),
        cleanString(data.job_title, 120),
        isOneOf(cleanString(data.source, 40), LEAD_SOURCES, 'Website'),
        isOneOf(cleanString(data.status, 30), LEAD_STATUSES, 'New'),
        isOneOf(cleanString(data.priority, 20), PRIORITIES, 'Medium'),
        Math.max(0, toFloat(data.estimated_value)),
        toInt(data.assigned_to, 1),
        cleanString(data.notes),
        leadId,
      ],
    )
    return res.json({ ok: true, message: 'Lead updated successfully.' })
  }))
  .delete(route(async (req, res) => {
    const result = await query('DELETE FROM leads WHERE id = ?', [toInt(req.params.lead_id)])
    if (!result.affectedRows) return sendNotFound(res, 'Lead not found.')
    return res.json({ ok: true, message: 'Lead deleted successfully.' })
  }))

app.post('/api/leads/:lead_id/convert', route(async (req, res) => {
  const leadId = toInt(req.params.lead_id)
  const data = req.body || {}
  const createDeal = data.create_deal !== false
  const dealTitle = cleanString(data.deal_title, 180)
  const dealValue = toFloat(data.deal_value, null)
  const expectedClose = parseDate(data.expected_close_date)
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [lead] = await query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [leadId], connection)
    if (!lead) {
      await connection.rollback()
      return sendNotFound(res, 'Lead not found.')
    }
    if (lead.status === 'Converted' && lead.converted_contact_id) {
      await connection.rollback()
      return res.status(400).json({ ok: false, error: 'This lead has already been converted.' })
    }

    let companyId = null
    if (lead.company_name) {
      const [company] = await query('SELECT id FROM companies WHERE LOWER(name) = LOWER(?) LIMIT 1', [lead.company_name], connection)
      if (company) companyId = company.id
      else {
        const result = await query(
          'INSERT INTO companies (name, industry, owner_id, description) VALUES (?, ?, ?, ?)',
          [
            lead.company_name,
            cleanString(data.industry, 100) || 'Technology',
            lead.assigned_to || 1,
            `Created automatically upon converting lead ${lead.first_name} ${lead.last_name}.`,
          ],
          connection,
        )
        companyId = result.insertId
      }
    }

    let contactId
    const [existingContact] = await query('SELECT id FROM contacts WHERE LOWER(email) = LOWER(?) LIMIT 1', [lead.email], connection)
    if (existingContact) contactId = existingContact.id
    else {
      const result = await query(
        "INSERT INTO contacts (first_name, last_name, email, phone, job_title, company_id, status, notes, owner_id) " +
        "VALUES (?, ?, ?, ?, ?, ?, 'Active', ?, ?)",
        [
          lead.first_name,
          lead.last_name,
          lead.email.toLowerCase(),
          lead.phone,
          lead.job_title,
          companyId,
          lead.notes,
          lead.assigned_to || 1,
        ],
        connection,
      )
      contactId = result.insertId
    }

    let dealId = null
    if (createDeal) {
      const finalTitle = dealTitle || `${lead.company_name || `${lead.first_name} ${lead.last_name}`} - Opportunity`
      const finalValue = dealValue ?? Number(lead.estimated_value || 0)
      const closeDate = expectedClose || dateSql(new Date(Date.now() + 30 * 86400000))
      const result = await query(
        "INSERT INTO deals (title, company_id, contact_id, owner_id, value, stage, probability, expected_close_date, description) " +
        "VALUES (?, ?, ?, ?, ?, 'Qualified', 40, ?, ?)",
        [finalTitle, companyId, contactId, lead.assigned_to || 1, finalValue, closeDate, `Converted from lead (${lead.source}).`],
        connection,
      )
      dealId = result.insertId
    }

    await query(
      "INSERT INTO activities (activity_type, subject, description, activity_date, duration_minutes, outcome, contact_id, company_id, deal_id, user_id) " +
      "VALUES ('Follow-up', ?, ?, NOW(), 15, 'Lead Converted', ?, ?, ?, ?)",
      [
        `Converted Lead: ${lead.first_name} ${lead.last_name}`,
        `Converted lead from ${lead.source} into Contact #${contactId}${dealId ? ` and Deal #${dealId}.` : '.'}`,
        contactId,
        companyId,
        dealId,
        lead.assigned_to || 1,
      ],
      connection,
    )
    await query(
      "UPDATE leads SET status = 'Converted', converted_contact_id = ?, converted_deal_id = ?, converted_at = NOW() WHERE id = ?",
      [contactId, dealId, leadId],
      connection,
    )
    await connection.commit()
    return res.json({
      ok: true,
      message: `Lead converted into Contact${dealId ? ' and Deal' : ''} successfully!`,
      contact_id: contactId,
      company_id: companyId,
      deal_id: dealId,
    })
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}))

app.route('/api/deals')
  .get(route(async (req, res) => {
    const { page, perPage, offset } = pagination(req)
    const term = cleanString(req.query.q, 100)
    const stage = cleanString(req.query.stage, 30)
    const companyId = toInt(req.query.company_id)
    const sortColumns = {
      created_at: 'd.created_at',
      title: 'd.title',
      value: 'd.value',
      stage: "FIELD(d.stage, 'New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost')",
      expected_close_date: 'd.expected_close_date',
    }
    const sortColumn = sortColumns[req.query.sort_by] || sortColumns.created_at
    const sortDirection = String(req.query.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC'
    const clauses = ['1=1']
    const params = []
    if (term) {
      clauses.push('(d.title LIKE ? OR co.name LIKE ? OR c.first_name LIKE ? OR c.last_name LIKE ?)')
      params.push(...Array(4).fill(`%${term}%`))
    }
    if (DEAL_STAGES.includes(stage)) {
      clauses.push('d.stage = ?')
      params.push(stage)
    }
    if (companyId) {
      clauses.push('d.company_id = ?')
      params.push(companyId)
    }
    const where = clauses.join(' AND ')
    const joins = 'FROM deals d LEFT JOIN companies co ON d.company_id = co.id LEFT JOIN contacts c ON d.contact_id = c.id'
    const [count] = await query(`SELECT COUNT(*) AS total ${joins} WHERE ${where}`, params)
    const items = await query(
      `SELECT d.*, co.name AS company_name, CONCAT(c.first_name, ' ', c.last_name) AS contact_name, u.full_name AS owner_name ` +
      `${joins} LEFT JOIN users u ON d.owner_id = u.id WHERE ${where} ` +
      `ORDER BY ${sortColumn} ${sortDirection} LIMIT ? OFFSET ?`,
      [...params, perPage, offset],
    )
    const [summary] = await query(
      "SELECT COALESCE(SUM(CASE WHEN stage NOT IN ('Won', 'Lost') THEN value ELSE 0 END), 0) AS open_pipeline, " +
      "COALESCE(SUM(CASE WHEN stage NOT IN ('Won', 'Lost') THEN value * (probability / 100.0) ELSE 0 END), 0) AS weighted_pipeline, " +
      "COALESCE(SUM(CASE WHEN stage = 'Won' THEN value ELSE 0 END), 0) AS won_revenue, " +
      "SUM(CASE WHEN stage = 'Won' THEN 1 ELSE 0 END) AS won_count, SUM(CASE WHEN stage = 'Lost' THEN 1 ELSE 0 END) AS lost_count FROM deals",
    )
    const wonCount = Number(summary.won_count || 0)
    const lostCount = Number(summary.lost_count || 0)
    return res.json({
      ok: true,
      items,
      total: Number(count.total),
      page,
      per_page: perPage,
      summary: {
        open_pipeline: Number(summary.open_pipeline),
        weighted_pipeline: Number(Number(summary.weighted_pipeline).toFixed(2)),
        won_revenue: Number(summary.won_revenue),
        won_count: wonCount,
        lost_count: lostCount,
        win_rate: wonCount + lostCount ? Number(((wonCount / (wonCount + lostCount)) * 100).toFixed(1)) : 0,
      },
    })
  }))
  .post(route(async (req, res) => {
    const data = req.body || {}
    const title = cleanString(data.title, 180)
    if (!title) return res.status(400).json({ ok: false, error: 'Deal title is required.' })
    const stage = isOneOf(cleanString(data.stage, 30), DEAL_STAGES, 'New')
    const probability = Math.min(100, Math.max(0, toInt(data.probability, STAGE_PROBABILITIES[stage])))
    const result = await query(
      'INSERT INTO deals (title, company_id, contact_id, owner_id, value, stage, probability, expected_close_date, closed_at, lost_reason, description) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        title,
        toInt(data.company_id),
        toInt(data.contact_id),
        toInt(data.owner_id, 1),
        Math.max(0, toFloat(data.value)),
        stage,
        probability,
        parseDate(data.expected_close_date),
        ['Won', 'Lost'].includes(stage) ? datetimeSql() : null,
        cleanString(data.lost_reason, 255),
        cleanString(data.description),
      ],
    )
    return res.status(201).json({ ok: true, id: result.insertId, message: 'Deal created successfully.' })
  }))

app.route('/api/deals/:deal_id')
  .put(route(async (req, res) => {
    const data = req.body || {}
    const title = cleanString(data.title, 180)
    if (!title) return res.status(400).json({ ok: false, error: 'Deal title is required.' })
    const dealId = toInt(req.params.deal_id)
    const stage = isOneOf(cleanString(data.stage, 30), DEAL_STAGES, 'New')
    const [existing] = await query('SELECT stage, closed_at FROM deals WHERE id = ?', [dealId])
    if (!existing) return sendNotFound(res, 'Deal not found.')
    let closedAt = existing.closed_at
    if (['Won', 'Lost'].includes(stage) && !['Won', 'Lost'].includes(existing.stage)) closedAt = datetimeSql()
    else if (!['Won', 'Lost'].includes(stage)) closedAt = null
    await query(
      'UPDATE deals SET title=?, company_id=?, contact_id=?, owner_id=?, value=?, stage=?, probability=?, expected_close_date=?, closed_at=?, lost_reason=?, description=? WHERE id=?',
      [
        title,
        toInt(data.company_id),
        toInt(data.contact_id),
        toInt(data.owner_id, 1),
        Math.max(0, toFloat(data.value)),
        stage,
        Math.min(100, Math.max(0, toInt(data.probability, STAGE_PROBABILITIES[stage]))),
        parseDate(data.expected_close_date),
        closedAt,
        cleanString(data.lost_reason, 255),
        cleanString(data.description),
        dealId,
      ],
    )
    return res.json({ ok: true, message: 'Deal updated successfully.' })
  }))
  .delete(route(async (req, res) => {
    const result = await query('DELETE FROM deals WHERE id = ?', [toInt(req.params.deal_id)])
    if (!result.affectedRows) return sendNotFound(res, 'Deal not found.')
    return res.json({ ok: true, message: 'Deal deleted successfully.' })
  }))

app.patch('/api/deals/:deal_id/stage', route(async (req, res) => {
  const dealId = toInt(req.params.deal_id)
  const stage = cleanString(req.body?.stage, 30)
  if (!DEAL_STAGES.includes(stage)) return res.status(400).json({ ok: false, error: 'Invalid pipeline stage.' })
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [deal] = await query('SELECT id, title, stage, company_id, contact_id, owner_id FROM deals WHERE id = ?', [dealId], connection)
    if (!deal) {
      await connection.rollback()
      return sendNotFound(res, 'Deal not found.')
    }
    await query(
      'UPDATE deals SET stage = ?, probability = ?, closed_at = ? WHERE id = ?',
      [stage, STAGE_PROBABILITIES[stage], ['Won', 'Lost'].includes(stage) ? datetimeSql() : null, dealId],
      connection,
    )
    if (deal.stage !== stage) {
      await query(
        "INSERT INTO activities (activity_type, subject, description, activity_date, duration_minutes, outcome, contact_id, company_id, deal_id, user_id) " +
        "VALUES ('Follow-up', ?, ?, NOW(), 5, ?, ?, ?, ?, ?)",
        [
          `Deal moved to ${stage}: ${deal.title}`,
          `Pipeline stage updated from ${deal.stage} to ${stage}.`,
          `Stage: ${stage}`,
          deal.contact_id,
          deal.company_id,
          dealId,
          deal.owner_id || 1,
        ],
        connection,
      )
    }
    await connection.commit()
    return res.json({ ok: true, message: `Deal moved to ${stage}.` })
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}))

app.route('/api/tasks')
  .get(route(async (req, res) => {
    const { page, perPage, offset } = pagination(req)
    const term = cleanString(req.query.q, 100)
    const status = cleanString(req.query.status, 30)
    const priority = cleanString(req.query.priority, 20)
    const dueFilter = cleanString(req.query.due_filter, 20)
    const clauses = ['1=1']
    const params = []
    if (term) {
      clauses.push('(t.title LIKE ? OR t.description LIKE ?)')
      params.push(`%${term}%`, `%${term}%`)
    }
    if (status === 'Overdue') clauses.push("t.status != 'Completed' AND t.due_date < NOW()")
    else if (TASK_STATUSES.includes(status)) {
      clauses.push('t.status = ?')
      params.push(status)
    }
    if (PRIORITIES.includes(priority)) {
      clauses.push('t.priority = ?')
      params.push(priority)
    }
    if (dueFilter === 'overdue') clauses.push("t.status != 'Completed' AND t.due_date < NOW()")
    else if (dueFilter === 'today') clauses.push('DATE(t.due_date) = CURDATE()')
    else if (dueFilter === 'week') clauses.push('t.due_date BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 7 DAY)')
    const where = clauses.join(' AND ')
    const [count] = await query(`SELECT COUNT(*) AS total FROM tasks t WHERE ${where}`, params)
    const items = await query(
      'SELECT t.*, u.full_name AS assignee_name, CONCAT(c.first_name, ?, c.last_name) AS contact_name, ' +
      "co.name AS company_name, d.title AS deal_title, (t.status != 'Completed' AND t.due_date < NOW()) AS is_overdue " +
      'FROM tasks t LEFT JOIN users u ON t.assigned_to = u.id LEFT JOIN contacts c ON t.contact_id = c.id ' +
      'LEFT JOIN companies co ON t.company_id = co.id LEFT JOIN deals d ON t.deal_id = d.id ' +
      `WHERE ${where} ORDER BY (t.status = 'Completed') ASC, t.due_date ASC LIMIT ? OFFSET ?`,
      [' ', ...params, perPage, offset],
    )
    return res.json({ ok: true, items, total: Number(count.total), page, per_page: perPage })
  }))
  .post(route(async (req, res) => {
    const data = req.body || {}
    const title = cleanString(data.title, 200)
    const dueDate = parseDatetime(data.due_date)
    if (!title) return res.status(400).json({ ok: false, error: 'Task title is required.' })
    if (!dueDate) return res.status(400).json({ ok: false, error: 'A valid deadline is required.' })
    const status = isOneOf(cleanString(data.status, 20), TASK_STATUSES, 'Pending')
    const result = await query(
      'INSERT INTO tasks (title, description, due_date, priority, status, assigned_to, contact_id, company_id, deal_id, completed_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        title,
        cleanString(data.description),
        dueDate,
        isOneOf(cleanString(data.priority, 20), PRIORITIES, 'Medium'),
        status,
        toInt(data.assigned_to, 1),
        toInt(data.contact_id),
        toInt(data.company_id),
        toInt(data.deal_id),
        status === 'Completed' ? datetimeSql() : null,
      ],
    )
    return res.status(201).json({ ok: true, id: result.insertId, message: 'Task created successfully.' })
  }))

app.route('/api/tasks/:task_id')
  .put(route(async (req, res) => {
    const data = req.body || {}
    const title = cleanString(data.title, 200)
    const dueDate = parseDatetime(data.due_date)
    if (!title || !dueDate) return res.status(400).json({ ok: false, error: 'Title and due date are required.' })
    const status = isOneOf(cleanString(data.status, 20), TASK_STATUSES, 'Pending')
    await query(
      'UPDATE tasks SET title=?, description=?, due_date=?, priority=?, status=?, assigned_to=?, contact_id=?, company_id=?, deal_id=?, completed_at=? WHERE id=?',
      [
        title,
        cleanString(data.description),
        dueDate,
        isOneOf(cleanString(data.priority, 20), PRIORITIES, 'Medium'),
        status,
        toInt(data.assigned_to, 1),
        toInt(data.contact_id),
        toInt(data.company_id),
        toInt(data.deal_id),
        status === 'Completed' ? datetimeSql() : null,
        toInt(req.params.task_id),
      ],
    )
    return res.json({ ok: true, message: 'Task updated successfully.' })
  }))
  .delete(route(async (req, res) => {
    const result = await query('DELETE FROM tasks WHERE id = ?', [toInt(req.params.task_id)])
    if (!result.affectedRows) return sendNotFound(res, 'Task not found.')
    return res.json({ ok: true, message: 'Task deleted successfully.' })
  }))

app.patch('/api/tasks/:task_id/toggle', route(async (req, res) => {
  const taskId = toInt(req.params.task_id)
  const [task] = await query('SELECT id, status FROM tasks WHERE id = ?', [taskId])
  if (!task) return sendNotFound(res, 'Task not found.')
  const status = task.status === 'Completed' ? 'Pending' : 'Completed'
  await query('UPDATE tasks SET status = ?, completed_at = ? WHERE id = ?', [
    status,
    status === 'Completed' ? datetimeSql() : null,
    taskId,
  ])
  return res.json({ ok: true, status, message: `Task marked as ${status}.` })
}))

app.route('/api/activities')
  .get(route(async (req, res) => {
    const { page, perPage, offset } = pagination(req)
    const term = cleanString(req.query.q, 100)
    const type = cleanString(req.query.activity_type, 30)
    const clauses = ['1=1']
    const params = []
    if (term) {
      clauses.push('(a.subject LIKE ? OR a.description LIKE ? OR a.outcome LIKE ?)')
      params.push(...Array(3).fill(`%${term}%`))
    }
    if (ACTIVITY_TYPES.includes(type)) {
      clauses.push('a.activity_type = ?')
      params.push(type)
    }
    const where = clauses.join(' AND ')
    const [count] = await query(`SELECT COUNT(*) AS total FROM activities a WHERE ${where}`, params)
    const items = await query(
      "SELECT a.*, CONCAT(c.first_name, ' ', c.last_name) AS contact_name, co.name AS company_name, " +
      'd.title AS deal_title, u.full_name AS user_name FROM activities a ' +
      'LEFT JOIN contacts c ON a.contact_id = c.id LEFT JOIN companies co ON a.company_id = co.id ' +
      'LEFT JOIN deals d ON a.deal_id = d.id LEFT JOIN users u ON a.user_id = u.id ' +
      `WHERE ${where} ORDER BY a.activity_date DESC LIMIT ? OFFSET ?`,
      [...params, perPage, offset],
    )
    return res.json({ ok: true, items, total: Number(count.total), page, per_page: perPage })
  }))
  .post(route(async (req, res) => {
    const data = req.body || {}
    const subject = cleanString(data.subject, 200)
    if (!subject) return res.status(400).json({ ok: false, error: 'Activity subject is required.' })
    const result = await query(
      'INSERT INTO activities (activity_type, subject, description, activity_date, duration_minutes, outcome, contact_id, company_id, deal_id, user_id) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        isOneOf(cleanString(data.activity_type, 30), ACTIVITY_TYPES, 'Call'),
        subject,
        cleanString(data.description),
        parseDatetime(data.activity_date, datetimeSql()),
        Math.max(1, toInt(data.duration_minutes, 30)),
        cleanString(data.outcome, 120),
        toInt(data.contact_id),
        toInt(data.company_id),
        toInt(data.deal_id),
        toInt(data.user_id, 1),
      ],
    )
    return res.status(201).json({ ok: true, id: result.insertId, message: 'Activity logged successfully.' })
  }))

app.route('/api/activities/:activity_id')
  .put(route(async (req, res) => {
    const data = req.body || {}
    const subject = cleanString(data.subject, 200)
    if (!subject) return res.status(400).json({ ok: false, error: 'Activity subject is required.' })
    await query(
      'UPDATE activities SET activity_type=?, subject=?, description=?, activity_date=?, duration_minutes=?, outcome=?, contact_id=?, company_id=?, deal_id=?, user_id=? WHERE id=?',
      [
        isOneOf(cleanString(data.activity_type, 30), ACTIVITY_TYPES, 'Call'),
        subject,
        cleanString(data.description),
        parseDatetime(data.activity_date, datetimeSql()),
        Math.max(1, toInt(data.duration_minutes, 30)),
        cleanString(data.outcome, 120),
        toInt(data.contact_id),
        toInt(data.company_id),
        toInt(data.deal_id),
        toInt(data.user_id, 1),
        toInt(req.params.activity_id),
      ],
    )
    return res.json({ ok: true, message: 'Activity updated successfully.' })
  }))
  .delete(route(async (req, res) => {
    const result = await query('DELETE FROM activities WHERE id = ?', [toInt(req.params.activity_id)])
    if (!result.affectedRows) return sendNotFound(res, 'Activity not found.')
    return res.json({ ok: true, message: 'Activity deleted successfully.' })
  }))

app.route('/api/notes')
  .get(route(async (req, res) => {
    const term = cleanString(req.query.q, 100)
    const contactId = toInt(req.query.contact_id)
    const companyId = toInt(req.query.company_id)
    const dealId = toInt(req.query.deal_id)
    const clauses = ['1=1']
    const params = []
    if (term) {
      clauses.push('(n.title LIKE ? OR n.content LIKE ?)')
      params.push(`%${term}%`, `%${term}%`)
    }
    if (contactId) {
      clauses.push('n.contact_id = ?')
      params.push(contactId)
    }
    if (companyId) {
      clauses.push('n.company_id = ?')
      params.push(companyId)
    }
    if (dealId) {
      clauses.push('n.deal_id = ?')
      params.push(dealId)
    }
    if (req.query.pinned === '1') clauses.push('n.is_pinned = 1')
    const items = await query(
      "SELECT n.*, CONCAT(c.first_name, ' ', c.last_name) AS contact_name, co.name AS company_name, " +
      'd.title AS deal_title, u.full_name AS user_name FROM notes n ' +
      'LEFT JOIN contacts c ON n.contact_id = c.id LEFT JOIN companies co ON n.company_id = co.id ' +
      'LEFT JOIN deals d ON n.deal_id = d.id LEFT JOIN users u ON n.user_id = u.id ' +
      `WHERE ${clauses.join(' AND ')} ORDER BY n.is_pinned DESC, n.updated_at DESC`,
      params,
    )
    return res.json({ ok: true, items, total: items.length })
  }))
  .post(route(async (req, res) => {
    const data = req.body || {}
    const content = cleanString(data.content)
    if (!content) return res.status(400).json({ ok: false, error: 'Note content cannot be empty.' })
    const result = await query(
      'INSERT INTO notes (title, content, contact_id, company_id, deal_id, user_id, is_pinned) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        cleanString(data.title, 180),
        content,
        toInt(data.contact_id),
        toInt(data.company_id),
        toInt(data.deal_id),
        toInt(data.user_id, 1),
        asBool(data.is_pinned) ? 1 : 0,
      ],
    )
    return res.status(201).json({ ok: true, id: result.insertId, message: 'Note saved successfully.' })
  }))

app.route('/api/notes/:note_id')
  .put(route(async (req, res) => {
    const data = req.body || {}
    const content = cleanString(data.content)
    if (!content) return res.status(400).json({ ok: false, error: 'Note content cannot be empty.' })
    await query(
      'UPDATE notes SET title=?, content=?, contact_id=?, company_id=?, deal_id=?, is_pinned=? WHERE id=?',
      [
        cleanString(data.title, 180),
        content,
        toInt(data.contact_id),
        toInt(data.company_id),
        toInt(data.deal_id),
        asBool(data.is_pinned) ? 1 : 0,
        toInt(req.params.note_id),
      ],
    )
    return res.json({ ok: true, message: 'Note updated successfully.' })
  }))
  .delete(route(async (req, res) => {
    const result = await query('DELETE FROM notes WHERE id = ?', [toInt(req.params.note_id)])
    if (!result.affectedRows) return sendNotFound(res, 'Note not found.')
    return res.json({ ok: true, message: 'Note deleted successfully.' })
  }))

function resolveDateWindow(req) {
  const range = String(req.query.range || '1y').toLowerCase().trim()
  const start = parseDate(req.query.start_date)
  const end = parseDate(req.query.end_date)
  const now = new Date()
  if (start && end) {
    const startDate = new Date(`${start}T00:00:00`)
    const endDate = new Date(`${end}T23:59:59`)
    const spanDays = Math.max(1, Math.floor((endDate - startDate) / 86400000))
    return { start: startDate, end: endDate, granularity: spanDays <= 45 ? 'day' : 'month', range: 'custom' }
  }
  const dayRanges = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 }
  if (dayRanges[range]) {
    const startDate = new Date(now)
    startDate.setDate(startDate.getDate() - dayRanges[range])
    return {
      start: startDate,
      end: now,
      granularity: range === '7d' || range === '30d' ? 'day' : 'month',
      range,
    }
  }
  return { start: new Date(2000, 0, 1), end: now, granularity: 'month', range: 'all' }
}

async function buildAnalyticsPayload(req) {
  const window = resolveDateWindow(req)
  const start = datetimeSql(window.start)
  const end = datetimeSql(window.end)
  const bucketFormat = window.granularity === 'day' ? '%Y-%m-%d' : '%Y-%m'
  const labelFormat = window.granularity === 'day' ? '%b %d' : '%b %Y'

  const contactBuckets = await query(
    `SELECT DATE_FORMAT(created_at, '${bucketFormat}') AS bucket, DATE_FORMAT(MIN(created_at), '${labelFormat}') AS label, COUNT(*) AS cnt ` +
    'FROM contacts WHERE created_at BETWEEN ? AND ? GROUP BY bucket ORDER BY bucket ASC',
    [start, end],
  )
  const [contactsBefore] = await query('SELECT COUNT(*) AS base FROM contacts WHERE created_at < ?', [start])
  let runningContacts = Number(contactsBefore.base || 0)
  const contactsOverTime = contactBuckets.map((row) => {
    runningContacts += Number(row.cnt)
    return { bucket: row.bucket, label: row.label, new_contacts: Number(row.cnt), total_contacts: runningContacts }
  })

  const leadsOverTime = (await query(
    `SELECT DATE_FORMAT(created_at, '${bucketFormat}') AS bucket, DATE_FORMAT(MIN(created_at), '${labelFormat}') AS label, COUNT(*) AS cnt ` +
    'FROM leads WHERE created_at BETWEEN ? AND ? GROUP BY bucket ORDER BY bucket ASC',
    [start, end],
  )).map((row) => ({ bucket: row.bucket, label: row.label, count: Number(row.cnt) }))

  const [leadStats] = await query(
    "SELECT COUNT(*) AS total_leads, " +
    "SUM(CASE WHEN status = 'Converted' THEN 1 ELSE 0 END) AS converted_leads, " +
    "SUM(CASE WHEN status = 'Qualified' THEN 1 ELSE 0 END) AS qualified_leads, " +
    "SUM(CASE WHEN status = 'Contacted' THEN 1 ELSE 0 END) AS contacted_leads, " +
    "SUM(CASE WHEN status = 'New' THEN 1 ELSE 0 END) AS new_leads, " +
    "SUM(CASE WHEN status = 'Unqualified' THEN 1 ELSE 0 END) AS unqualified_leads " +
    'FROM leads WHERE created_at BETWEEN ? AND ?',
    [start, end],
  )
  const totalLeads = Number(leadStats.total_leads || 0)
  const convertedLeads = Number(leadStats.converted_leads || 0)
  const conversionRate = totalLeads ? Number(((convertedLeads / totalLeads) * 100).toFixed(1)) : 0
  const conversionSeries = (await query(
    `SELECT DATE_FORMAT(created_at, '${bucketFormat}') AS bucket, DATE_FORMAT(MIN(created_at), '${labelFormat}') AS label, ` +
    "COUNT(*) AS total, SUM(CASE WHEN status = 'Converted' THEN 1 ELSE 0 END) AS converted " +
    'FROM leads WHERE created_at BETWEEN ? AND ? GROUP BY bucket ORDER BY bucket ASC',
    [start, end],
  )).map((row) => {
    const total = Number(row.total || 0)
    const converted = Number(row.converted || 0)
    return { label: row.label, total, converted, rate: total ? Number(((converted / total) * 100).toFixed(1)) : 0 }
  })

  const dealsOverTime = (await query(
    `SELECT DATE_FORMAT(created_at, '${bucketFormat}') AS bucket, DATE_FORMAT(MIN(created_at), '${labelFormat}') AS label, ` +
    'COUNT(*) AS cnt, COALESCE(SUM(value), 0) AS total_value FROM deals ' +
    'WHERE created_at BETWEEN ? AND ? GROUP BY bucket ORDER BY bucket ASC',
    [start, end],
  )).map((row) => ({ label: row.label, count: Number(row.cnt), total_value: Number(row.total_value) }))

  const [wonLost] = await query(
    "SELECT SUM(CASE WHEN stage = 'Won' THEN 1 ELSE 0 END) AS won_count, " +
    "COALESCE(SUM(CASE WHEN stage = 'Won' THEN value ELSE 0 END), 0) AS won_value, " +
    "SUM(CASE WHEN stage = 'Lost' THEN 1 ELSE 0 END) AS lost_count, " +
    "COALESCE(SUM(CASE WHEN stage = 'Lost' THEN value ELSE 0 END), 0) AS lost_value, " +
    "SUM(CASE WHEN stage NOT IN ('Won', 'Lost') THEN 1 ELSE 0 END) AS open_count " +
    'FROM deals WHERE created_at BETWEEN ? AND ?',
    [start, end],
  )
  const wonCount = Number(wonLost.won_count || 0)
  const lostCount = Number(wonLost.lost_count || 0)
  const winRate = wonCount + lostCount ? Number(((wonCount / (wonCount + lostCount)) * 100).toFixed(1)) : 0

  const revenueOverTime = (await query(
    `SELECT DATE_FORMAT(COALESCE(closed_at, updated_at, created_at), '${bucketFormat}') AS bucket, ` +
    `DATE_FORMAT(MIN(COALESCE(closed_at, updated_at, created_at)), '${labelFormat}') AS label, ` +
    'COALESCE(SUM(value), 0) AS revenue, COUNT(*) AS deals_won FROM deals WHERE stage = \'Won\' ' +
    'AND COALESCE(closed_at, updated_at, created_at) BETWEEN ? AND ? GROUP BY bucket ORDER BY bucket ASC',
    [start, end],
  )).reduce((acc, row) => {
    const revenue = Number(row.revenue)
    const prior = acc.length ? acc[acc.length - 1].cumulative_revenue : 0
    acc.push({
      label: row.label,
      revenue,
      cumulative_revenue: prior + revenue,
      deals_won: Number(row.deals_won),
    })
    return acc
  }, [])

  const stageRows = await query(
    'SELECT stage, COUNT(*) AS deal_count, COALESCE(SUM(value), 0) AS total_value FROM deals ' +
    'WHERE created_at BETWEEN ? AND ? GROUP BY stage',
    [start, end],
  )
  const stageLookup = Object.fromEntries(stageRows.map((row) => [row.stage, row]))
  const pipelineByStage = DEAL_STAGES.map((stage) => {
    const row = stageLookup[stage] || { deal_count: 0, total_value: 0 }
    return { stage, deal_count: Number(row.deal_count), total_value: Number(row.total_value) }
  })

  const [taskStats] = await query(
    "SELECT SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed_count, " +
    "SUM(CASE WHEN status = 'In Progress' AND due_date >= NOW() THEN 1 ELSE 0 END) AS in_progress_count, " +
    "SUM(CASE WHEN status = 'Pending' AND due_date >= NOW() THEN 1 ELSE 0 END) AS pending_count, " +
    "SUM(CASE WHEN status != 'Completed' AND due_date < NOW() THEN 1 ELSE 0 END) AS overdue_count " +
    'FROM tasks WHERE created_at BETWEEN ? AND ?',
    [start, end],
  )
  const taskBreakdown = {
    completed: Number(taskStats.completed_count || 0),
    in_progress: Number(taskStats.in_progress_count || 0),
    pending: Number(taskStats.pending_count || 0),
    overdue: Number(taskStats.overdue_count || 0),
  }

  const activityRows = await query(
    `SELECT DATE_FORMAT(activity_date, '${bucketFormat}') AS bucket, DATE_FORMAT(MIN(activity_date), '${labelFormat}') AS label, ` +
    'activity_type, COUNT(*) AS cnt FROM activities WHERE activity_date BETWEEN ? AND ? ' +
    'GROUP BY bucket, activity_type ORDER BY bucket ASC',
    [start, end],
  )
  const activityBuckets = new Map()
  for (const row of activityRows) {
    if (!activityBuckets.has(row.bucket)) {
      activityBuckets.set(row.bucket, {
        bucket: row.bucket,
        label: row.label,
        ...Object.fromEntries(ACTIVITY_TYPES.map((type) => [type, 0])),
      })
    }
    activityBuckets.get(row.bucket)[row.activity_type] = Number(row.cnt)
  }

  const contactsByIndustry = (await query(
    "SELECT COALESCE(co.industry, 'Unassigned') AS industry, COUNT(c.id) AS contact_count " +
    'FROM contacts c LEFT JOIN companies co ON c.company_id = co.id WHERE c.created_at BETWEEN ? AND ? ' +
    'GROUP BY industry ORDER BY contact_count DESC LIMIT 8',
    [start, end],
  )).map((row) => ({ industry: row.industry, count: Number(row.contact_count) }))
  const contactsByCompany = (await query(
    "SELECT COALESCE(co.name, 'Independent') AS company_name, COUNT(c.id) AS contact_count " +
    'FROM contacts c LEFT JOIN companies co ON c.company_id = co.id WHERE c.created_at BETWEEN ? AND ? ' +
    'GROUP BY company_name ORDER BY contact_count DESC LIMIT 8',
    [start, end],
  )).map((row) => ({ company_name: row.company_name, count: Number(row.contact_count) }))
  const leadSources = (await query(
    "SELECT source, COUNT(*) AS lead_count, SUM(CASE WHEN status = 'Converted' THEN 1 ELSE 0 END) AS converted_count, " +
    'COALESCE(SUM(estimated_value), 0) AS est_value FROM leads WHERE created_at BETWEEN ? AND ? ' +
    'GROUP BY source ORDER BY lead_count DESC',
    [start, end],
  )).map((row) => ({
    source: row.source,
    count: Number(row.lead_count),
    converted: Number(row.converted_count || 0),
    estimated_value: Number(row.est_value),
  }))
  const monthlyBusinessPerformance = (await query(
    "SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, DATE_FORMAT(MIN(created_at), '%b %Y') AS label, " +
    'COUNT(*) AS total_deals, SUM(CASE WHEN stage = \'Won\' THEN 1 ELSE 0 END) AS won_deals, ' +
    "COALESCE(SUM(CASE WHEN stage = 'Won' THEN value ELSE 0 END), 0) AS won_revenue, " +
    "COALESCE(SUM(CASE WHEN stage NOT IN ('Won', 'Lost') THEN value ELSE 0 END), 0) AS active_pipeline " +
    'FROM deals WHERE created_at BETWEEN ? AND ? GROUP BY ym ORDER BY ym ASC',
    [start, end],
  )).map((row) => ({
    ym: row.ym,
    label: row.label,
    total_deals: Number(row.total_deals),
    won_deals: Number(row.won_deals || 0),
    won_revenue: Number(row.won_revenue),
    active_pipeline: Number(row.active_pipeline),
  }))

  return {
    ok: true,
    range: window.range,
    granularity: window.granularity,
    start_date: dateSql(window.start),
    end_date: dateSql(window.end),
    last_updated: datetimeSql(),
    summary_kpis: {
      total_contacts_period: contactsOverTime.reduce((sum, row) => sum + row.new_contacts, 0),
      total_leads_period: totalLeads,
      lead_conversion_rate: conversionRate,
      won_revenue_period: Number(wonLost.won_value || 0),
      win_rate: winRate,
      tasks_completed: taskBreakdown.completed,
      tasks_pending_total: taskBreakdown.pending + taskBreakdown.in_progress + taskBreakdown.overdue,
    },
    charts: {
      contacts_over_time: contactsOverTime,
      leads_over_time: leadsOverTime,
      lead_conversion_rate: {
        overall_rate: conversionRate,
        funnel: {
          New: Number(leadStats.new_leads || 0),
          Contacted: Number(leadStats.contacted_leads || 0),
          Qualified: Number(leadStats.qualified_leads || 0),
          Converted: convertedLeads,
          Unqualified: Number(leadStats.unqualified_leads || 0),
        },
        series: conversionSeries,
      },
      deals_over_time: dealsOverTime,
      won_vs_lost: {
        won_count: wonCount,
        won_value: Number(wonLost.won_value || 0),
        lost_count: lostCount,
        lost_value: Number(wonLost.lost_value || 0),
        open_count: Number(wonLost.open_count || 0),
        win_rate: winRate,
      },
      revenue_over_time: revenueOverTime,
      pipeline_by_stage: pipelineByStage,
      tasks_completed_vs_pending: taskBreakdown,
      activities_over_time: [...activityBuckets.values()],
      contacts_by_industry: contactsByIndustry,
      contacts_by_company: contactsByCompany,
      lead_sources_distribution: leadSources,
      monthly_business_performance: monthlyBusinessPerformance,
    },
  }
}

app.get('/api/analytics', route(async (req, res) => {
  return res.json(await buildAnalyticsPayload(req))
}))

const csvCell = (value) => {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
const csvRow = (values) => values.map(csvCell).join(',')

app.get('/api/analytics/export', route(async (req, res) => {
  const payload = await buildAnalyticsPayload(req)
  const charts = payload.charts
  const rows = [
    ['NexusCRM Enterprise - Business Intelligence Report'],
    ['Generated At', payload.last_updated],
    ['Date Range', `${payload.start_date} to ${payload.end_date} (${payload.range})`],
    [],
    ['--- EXECUTIVE KPI SUMMARY ---'],
    ...Object.entries(payload.summary_kpis),
    [],
    ['--- SALES PIPELINE BY STAGE ---'],
    ['Stage', 'Deal Count', 'Total Value'],
    ...charts.pipeline_by_stage.map((row) => [row.stage, row.deal_count, row.total_value]),
    [],
    ['--- LEAD SOURCES DISTRIBUTION ---'],
    ['Source', 'Total Leads', 'Converted Leads', 'Estimated Value'],
    ...charts.lead_sources_distribution.map((row) => [row.source, row.count, row.converted, row.estimated_value]),
    [],
    ['--- MONTHLY BUSINESS PERFORMANCE ---'],
    ['Month', 'Total Deals', 'Won Deals', 'Won Revenue', 'Active Pipeline'],
    ...charts.monthly_business_performance.map((row) => [row.label, row.total_deals, row.won_deals, row.won_revenue, row.active_pipeline]),
    [],
    ['--- CONTACTS BY INDUSTRY ---'],
    ['Industry', 'Contact Count'],
    ...charts.contacts_by_industry.map((row) => [row.industry, row.count]),
  ]
  const csv = `\uFEFF${rows.map(csvRow).join('\r\n')}\r\n`
  const filename = `nexus_crm_bi_report_${datetimeSql().replace(/[-: ]/g, '')}.csv`
  res.type('text/csv')
  res.attachment(filename)
  return res.send(csv)
}))

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'API endpoint not found.' })
})

app.use((_req, res) => {
  res.sendFile(legacyUiPath)
})

app.use((error, req, res, _next) => {
  console.error(`[${req.method} ${req.path}]`, error)
  if (res.headersSent) return
  if (error.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ ok: false, error: 'A record with this unique email or identifier already exists.' })
  }
  if (error.code && String(error.code).startsWith('ER_')) {
    return res.status(500).json({ ok: false, error: `Database error: ${error.sqlMessage || error.message}` })
  }
  return res.status(500).json({ ok: false, error: 'Unexpected server error.' })
})

function optionValue(argv, name, fallback) {
  const index = argv.indexOf(name)
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--bootstrap')) {
    sessionSecret = await loadSessionSecret()
    process.exitCode = await runBootstrap()
    return
  }

  sessionSecret = await loadSessionSecret()
  dbConfig = loadDbConfig()
  try {
    if (argv.includes('--reset-admin')) {
      await initializeDatabase(dbConfig)
      await saveDbConfig(dbConfig)
      printAdminLogin(await ensureAdminLogin(dbConfig, true))
      sessionSecret = await rotateSessionSecret()
      return
    }

    if (argv.includes('--init-db')) {
      console.log(await initializeDatabase(dbConfig, true))
      await saveDbConfig(dbConfig)
      printAdminLogin(await ensureAdminLogin(dbConfig))
      sessionSecret = await rotateSessionSecret()
      return
    }

    console.log(await initializeDatabase(dbConfig))
    printAdminLogin(await ensureAdminLogin(dbConfig))
    pool = createPool(dbConfig)
  } catch (error) {
    console.error(`[ERROR] MySQL initialization failed: ${error.message}`)
    console.error('Run "npm run bootstrap" to configure database credentials and initialize the schema.')
    process.exitCode = 1
    return
  }

  const host = optionValue(argv, '--host', process.env.CRM_HOST || '127.0.0.1')
  const port = Number(optionValue(argv, '--port', process.env.PORT || 5000))
  const server = app.listen(port, host, () => {
    console.log(`NexusCRM Node.js API listening at http://${host}:${port}`)
    console.log('Press Ctrl+C to stop the server.')
  })

  const shutdown = () => {
    server.close(async () => {
      if (pool) await pool.end()
      process.exit(0)
    })
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error('[FATAL]', error)
    process.exitCode = 1
  })
}

export { app, buildAnalyticsPayload, resolveDateWindow }
