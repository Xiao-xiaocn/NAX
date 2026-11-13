import crypto from 'crypto'
import { promisify } from 'util'

const pbkdf2 = promisify(crypto.pbkdf2)

const ITERATIONS = 100000
const KEY_LENGTH = 64
const DIGEST = 'sha512'

/**
 * Hash a password with PBKDF2-SHA512 (async, does not block the event loop).
 * Storage format stays `salt:hash` (hex) — compatible with existing users.
 */
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = await pbkdf2(password, salt, ITERATIONS, KEY_LENGTH, DIGEST)
  return `${salt}:${derived.toString('hex')}`
}

/**
 * Verify a password against a stored `salt:hash` value using a constant-time compare.
 */
export async function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false
  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false

  let expected
  try {
    expected = Buffer.from(hash, 'hex')
  } catch {
    return false
  }

  const derived = await pbkdf2(password, salt, ITERATIONS, KEY_LENGTH, DIGEST)
  if (expected.length !== derived.length) return false
  return crypto.timingSafeEqual(derived, expected)
}
