import fs from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import readline from 'node:readline/promises'
import mysql from 'mysql2/promise'
import crypto from 'node:crypto'
import { hashPassword } from './auth.js'

const backendDir = path.dirname(fileURLToPath(import.meta.url))
const configPath = path.join(backendDir, 'crm_config.json')
const schemaPath = path.join(backendDir, 'database.sql')
export const INITIAL_ADMIN_EMAIL = 'Goransh@nexuscrm.io'
export const INITIAL_ADMIN_PASSWORD = 'Admin123!'
const requiredTables = [
  'users',
  'companies',
  'contacts',
  'deals',
  'leads',
  'tasks',
  'activities',
  'notes',
  'crm_settings',
]

export function loadDbConfig() {
  let saved = {}
  try {
    saved = JSON.parse(readFileSync(configPath, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  return {
    host: process.env.CRM_DB_HOST || saved.host || '127.0.0.1',
    port: Number(process.env.CRM_DB_PORT || saved.port || 3306),
    user: process.env.CRM_DB_USER || saved.user || 'root',
    password: process.env.CRM_DB_PASSWORD ?? saved.password ?? '',
    database: process.env.CRM_DB_NAME || saved.database || 'nexus_crm',
  }
}

export async function saveDbConfig(config) {
  const payload = {
    host: String(config.host || '127.0.0.1'),
    port: Number(config.port || 3306),
    user: String(config.user || 'root'),
    password: String(config.password || ''),
    database: String(config.database || 'nexus_crm'),
  }
  await fs.writeFile(configPath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
}

export async function connectToServer(config) {
  return mysql.createConnection({
    host: config.host,
    port: Number(config.port),
    user: config.user,
    password: config.password,
    charset: 'utf8mb4',
    connectTimeout: 8000,
    dateStrings: true,
    decimalNumbers: true,
  })
}

export function createPool(config) {
  return mysql.createPool({
    host: config.host,
    port: Number(config.port),
    user: config.user,
    password: config.password,
    database: config.database,
    charset: 'utf8mb4',
    connectTimeout: 8000,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
    decimalNumbers: true,
  })
}

export function splitSqlStatements(sql) {
  const statements = []
  let current = ''
  let single = false
  let double = false
  let backtick = false

  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i]
    const next = sql[i + 1]

    if (!single && !double && !backtick && char === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1
      continue
    }

    if (!single && !double && !backtick && char === '/' && next === '*') {
      i += 2
      while (i < sql.length - 1 && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1
      i += 1
      continue
    }

    if ((single || double) && char === '\\' && i + 1 < sql.length) {
      current += char + sql[i + 1]
      i += 1
      continue
    }

    if (char === "'" && !double && !backtick) single = !single
    else if (char === '"' && !single && !backtick) double = !double
    else if (char === '`' && !single && !double) backtick = !backtick

    if (char === ';' && !single && !double && !backtick) {
      if (current.trim()) statements.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }

  if (current.trim()) statements.push(current.trim())
  return statements
}

export async function initializeDatabase(config, force = false) {
  if (!/^[A-Za-z0-9_]+$/.test(config.database)) {
    throw new Error('Invalid database name. Use letters, numbers, and underscores only.')
  }

  const connection = await connectToServer(config)
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    )
    await connection.query(`USE \`${config.database}\``)
    const [tableRows] = await connection.query('SHOW TABLES')
    const existing = new Set(tableRows.map((row) => String(Object.values(row)[0]).toLowerCase()))

    if (!force && requiredTables.every((table) => existing.has(table))) {
      return `Database '${config.database}' is already initialized (${existing.size} tables verified).`
    }

    let sql = await fs.readFile(schemaPath, 'utf8')
    if (config.database !== 'nexus_crm') {
      sql = sql.replaceAll('`nexus_crm`', `\`${config.database}\``)
    }
    const statements = splitSqlStatements(sql)
    for (const statement of statements) await connection.query(statement)
    return `Database '${config.database}' initialized successfully (${statements.length} statements executed).`
  } finally {
    await connection.end()
  }
}

export async function ensureAdminLogin(config, force = false) {
  const connection = await connectToServer(config)
  try {
    await connection.query(`USE \`${config.database}\``)
    await connection.beginTransaction()
    const [setupRows] = await connection.execute(
      'SELECT setting_value FROM crm_settings WHERE setting_key = ?',
      ['auth_admin_setup_complete'],
    )
    const [admins] = await connection.execute(
      "SELECT id, email, full_name, is_active FROM users WHERE role = 'Admin' ORDER BY id ASC LIMIT 1 FOR UPDATE",
    )
    if (!force && setupRows.length && setupRows[0].setting_value === '2' && admins[0]?.is_active) {
      await connection.commit()
      return null
    }

    const password = force
      ? crypto.randomBytes(24).toString('base64url')
      : INITIAL_ADMIN_PASSWORD
    const passwordHash = await hashPassword(password)
    const email = force && admins.length ? admins[0].email : INITIAL_ADMIN_EMAIL
    const [emailOwners] = await connection.execute(
      'SELECT id, role FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1',
      [email],
    )
    if (emailOwners.length && (!admins.length || Number(emailOwners[0].id) !== Number(admins[0].id))) {
      throw new Error(`Cannot configure the initial admin: ${email} is already assigned to another user.`)
    }

    if (admins.length) {
      await connection.execute(
        'UPDATE users SET full_name = ?, email = ?, password_hash = ?, is_active = 1 WHERE id = ?',
        [
          force ? admins[0].full_name : 'Goransh',
          email,
          passwordHash,
          admins[0].id,
        ],
      )
    } else {
      const [created] = await connection.execute(
        'INSERT INTO users (full_name, email, password_hash, role, avatar_color, is_active) VALUES (?, ?, ?, ?, ?, 1)',
        ['Goransh', email, passwordHash, 'Admin', '#4f46e5'],
      )
      if (!created.insertId) throw new Error('Could not create the initial admin account.')
    }

    await connection.execute(
      'INSERT INTO crm_settings (setting_key, setting_value) VALUES (?, ?) ' +
      'ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
      ['auth_admin_setup_complete', '2'],
    )
    await connection.commit()
    return { email, password }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    await connection.end()
  }
}

export function printAdminLogin(credentials) {
  if (!credentials) return
  console.log('\nAdmin login credentials (save these details securely):')
  console.log(`  Email:    ${credentials.email}`)
  console.log(`  Password: ${credentials.password}\n`)
}

export async function runBootstrap() {
  const config = loadDbConfig()
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const connection = await connectToServer(config)
        await connection.end()
        await saveDbConfig(config)
        const message = await initializeDatabase(config)
        const credentials = await ensureAdminLogin(config)
        printAdminLogin(credentials)
        console.log(`[OK] ${message}`)
        return 0
      } catch (error) {
        console.error(`[Attempt ${attempt}/3] MySQL connection/setup failed: ${error.message}`)
        if (!process.stdin.isTTY || attempt === 3) break

        config.host = (await terminal.question(`MySQL host [${config.host}]: `)).trim() || config.host
        const port = (await terminal.question(`MySQL port [${config.port}]: `)).trim()
        if (/^\d+$/.test(port)) config.port = Number(port)
        config.user = (await terminal.question(`MySQL username [${config.user}]: `)).trim() || config.user
        config.password = await terminal.question('MySQL password: ')
        config.database = (await terminal.question(`Database name [${config.database}]: `)).trim() || config.database
      }
    }

    console.error('Check that MySQL is running and that this account can create the database and tables.')
    return 1
  } finally {
    terminal.close()
  }
}
