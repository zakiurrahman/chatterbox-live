import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const SESSION_MS = 30 * 24 * 60 * 60 * 1000
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 }

export function createAccountStore(filePath) {
  const state = load(filePath)

  function save() {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    const temp = `${filePath}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify(state))
    fs.renameSync(temp, filePath)
  }

  function publicAccount(account) {
    return {
      id: account.id,
      username: account.username,
      email: account.email || '',
      name: account.name,
      color: account.color,
      about: account.email || `@${account.username}`,
      createdAt: account.createdAt,
    }
  }

  function findByUsername(username) {
    return state.accounts.find((account) => account.username === username) ?? null
  }

  function findByEmail(email) {
    return state.accounts.find((account) => account.email === email) ?? null
  }

  function findByLogin(identifier) {
    return findByUsername(identifier) || findByEmail(identifier)
  }

  function findById(id) {
    return state.accounts.find((account) => account.id === id) ?? null
  }

  function createAccount({ username, email, name, color, password }) {
    if (findByUsername(username)) {
      const error = new Error('That username is taken.')
      error.status = 409
      throw error
    }
    if (findByEmail(email)) {
      const error = new Error('That email is already registered.')
      error.status = 409
      throw error
    }
    const salt = crypto.randomBytes(16).toString('hex')
    const account = {
      id: `user-${crypto.randomUUID()}`,
      username,
      email,
      name,
      color,
      salt,
      hash: hashPassword(password, salt),
      createdAt: Date.now(),
    }
    state.accounts.push(account)
    save()
    return publicAccount(account)
  }

  function verifyLogin(identifier, password) {
    const account = findByLogin(identifier)
    if (!account) return null
    const actual = Buffer.from(hashPassword(password, account.salt), 'hex')
    const expected = Buffer.from(account.hash, 'hex')
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null
    return publicAccount(account)
  }

  function pruneSessions() {
    const now = Date.now()
    const before = state.sessions.length
    state.sessions = state.sessions.filter((item) => item.expiresAt >= now)
    if (state.sessions.length !== before) save()
  }

  function createSession(userId) {
    pruneSessions()
    const token = crypto.randomBytes(32).toString('hex')
    state.sessions.push({
      tokenHash: hashToken(token),
      userId,
      expiresAt: Date.now() + SESSION_MS,
    })
    save()
    return token
  }

  function readSession(token) {
    if (!token) return null
    pruneSessions()
    const session = state.sessions.find((item) => item.tokenHash === hashToken(token))
    if (!session || session.expiresAt < Date.now()) return null
    const account = findById(session.userId)
    return account ? publicAccount(account) : null
  }

  function deleteSession(token) {
    if (!token) return
    const tokenHash = hashToken(token)
    const before = state.sessions.length
    state.sessions = state.sessions.filter((item) => item.tokenHash !== tokenHash)
    if (state.sessions.length !== before) save()
  }

  function listAccounts() {
    return state.accounts.map(publicAccount)
  }

  function loadChats() {
    return state.chats
  }

  function saveChats(chats) {
    state.chats = chats
    save()
  }

  return {
    createAccount,
    verifyLogin,
    createSession,
    readSession,
    deleteSession,
    listAccounts,
    findById: (id) => {
      const account = findById(id)
      return account ? publicAccount(account) : null
    },
    loadChats,
    saveChats,
    sessionMaxAge: Math.floor(SESSION_MS / 1000),
  }
}

function load(filePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    return {
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      chats: Array.isArray(parsed.chats) ? parsed.chats : [],
    }
  } catch {
    return { accounts: [], sessions: [], chats: [] }
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, SCRYPT.keylen, SCRYPT).toString('hex')
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}
