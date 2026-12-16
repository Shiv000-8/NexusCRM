import crypto from 'node:crypto'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scrypt = promisify(crypto.scrypt)
const backendDir = path.dirname(fileURLToPath(import.meta.url))
const secretPath = path.join(backendDir, 'session.key')
const SALT_CHARACTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

export async function hashPassword(password) {
  const salt = Array.from(crypto.randomBytes(16), (byte) => SALT_CHARACTERS[byte % SALT_CHARACTERS.length]).join('')
  const hash = await scrypt(String(password), salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  return `scrypt:32768:8:1$${salt}$${hash.toString('hex')}`
}

export async function verifyPassword(password, encoded) {
  const match = /^scrypt:32768:8:1\$([A-Za-z0-9]{16})\$([a-f0-9]{128})$/.exec(String(encoded || ''))
  if (!match) return false
  const expected = Buffer.from(match[2], 'hex')
  const actual = await scrypt(String(password), match[1], expected.length, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  return crypto.timingSafeEqual(actual, expected)
}

export function createSessionToken(user, secret, now = Date.now(), lifetimeSeconds = 8 * 60 * 60) {
  const payload = Buffer.from(JSON.stringify({
    sub: Number(user.id),
    email: user.email,
    full_name: user.full_name,
    role: user.role,
    exp: Math.floor(now / 1000) + lifetimeSeconds,
  })).toString('base64url')
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function verifySessionToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [payload, signature] = parts
  const expected = crypto.createHmac('sha256', secret).update(payload).digest()
  let actual
  try {
    actual = Buffer.from(signature, 'base64url')
  } catch {
    return null
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null
  try {
    const user = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (!Number.isInteger(user.sub) || !Number.isFinite(user.exp) || user.exp <= Math.floor(now / 1000)) return null
    if (user.role !== 'Admin' || typeof user.email !== 'string') return null
    return { id: user.sub, email: user.email, full_name: user.full_name, role: user.role }
  } catch {
    return null
  }
}

export async function loadSessionSecret() {
  try {
    const secret = (await fs.readFile(secretPath, 'utf8')).trim()
    if (secret.length < 64) throw new Error('Stored session signing key is invalid.')
    return secret
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const secret = crypto.randomBytes(48).toString('hex')
    await fs.writeFile(secretPath, `${secret}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    return secret
  }
}

export async function rotateSessionSecret() {
  const secret = crypto.randomBytes(48).toString('hex')
  await fs.writeFile(secretPath, `${secret}\n`, { encoding: 'utf8', mode: 0o600 })
  return secret
}
