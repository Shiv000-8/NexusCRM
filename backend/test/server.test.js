import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { createSessionToken, hashPassword, verifyPassword, verifySessionToken } from '../auth.js'
import { INITIAL_ADMIN_EMAIL, INITIAL_ADMIN_PASSWORD, splitSqlStatements } from '../db.js'
import { app, resolveDateWindow } from '../server.js'

let server
let origin

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
})

test('SQL splitter respects quoted semicolons and strips comments', () => {
  assert.deepEqual(
    splitSqlStatements("SELECT 'a;b'; -- ignored ;\nSELECT `x;y`; /* ignored ; */ SELECT 3;"),
    ["SELECT 'a;b'", 'SELECT `x;y`', 'SELECT 3'],
  )
})

test('SQL loader splits the complete CRM schema', async () => {
  const schema = await fs.readFile(new URL('../database.sql', import.meta.url), 'utf8')
  const statements = splitSqlStatements(schema)
  assert.equal(statements.length, 31)
  assert.match(statements[0], /CREATE DATABASE IF NOT EXISTS `nexus_crm`/)
})

test('seed admin credentials match the configured initial login', async () => {
  const schema = await fs.readFile(new URL('../database.sql', import.meta.url), 'utf8')
  const match = /\(1, 'Goransh', '([^']+)', '([^']+)', 'Admin'/.exec(schema)
  assert.ok(match)
  assert.equal(match[1], INITIAL_ADMIN_EMAIL)
  assert.equal(await verifyPassword(INITIAL_ADMIN_PASSWORD, match[2]), true)
})

test('analytics date window supports presets and custom ranges', () => {
  const sevenDays = resolveDateWindow({ query: { range: '7d' } })
  assert.equal(sevenDays.range, '7d')
  assert.equal(sevenDays.granularity, 'day')
  assert.ok(Math.abs((sevenDays.end - sevenDays.start) / 86400000 - 7) < 0.01)

  const custom = resolveDateWindow({ query: { start_date: '2026-01-01', end_date: '2026-01-14' } })
  assert.equal(custom.range, 'custom')
  assert.equal(custom.granularity, 'day')
})

test('legacy UI is served and protected APIs require an admin session', async () => {
  const homepage = await fetch(`${origin}/`)
  assert.equal(homepage.status, 200)
  assert.match(await homepage.text(), /NexusCRM Enterprise/)

  const session = await fetch(`${origin}/api/auth/session`)
  assert.deepEqual(await session.json(), { ok: true, authenticated: false })

  const missingApi = await fetch(`${origin}/api/does-not-exist`)
  assert.equal(missingApi.status, 401)
  assert.deepEqual(await missingApi.json(), { ok: false, error: 'Admin sign-in is required.' })
})

test('invalid login input is rejected without a database connection', async () => {
  const response = await fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), { ok: false, error: 'Email and password are required.' })
})

test('admin passwords are scrypt-hashed and session tokens expire and reject tampering', async () => {
  const hash = await hashPassword('private-test-password')
  assert.notEqual(hash, 'private-test-password')
  assert.equal(await verifyPassword('private-test-password', hash), true)
  assert.equal(await verifyPassword('wrong-password', hash), false)

  const user = { id: 1, email: 'admin@example.test', full_name: 'CRM Admin', role: 'Admin' }
  const token = createSessionToken(user, 'test-signing-key', 1_000_000, 3600)
  assert.deepEqual(verifySessionToken(token, 'test-signing-key', 1_000_000), user)
  assert.equal(verifySessionToken(token, 'test-signing-key', 5_000_000), null)
  assert.equal(verifySessionToken(`${token}x`, 'test-signing-key', 1_000_000), null)
})
