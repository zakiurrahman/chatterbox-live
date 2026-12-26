import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { Server } from 'socket.io'
import { createAccountStore } from './accounts.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const DIST = path.join(ROOT, 'dist')
const STORE = path.join(ROOT, 'data', 'chatterbox.json')
const PORT = Number(process.env.PORT) || 3001
const MAX_MESSAGES = 200
const MAX_TEXT = 2000
const MAX_NAME = 24
const RATE_WINDOW_MS = 10_000
const RATE_LIMIT = 12
const TYPING_TTL_MS = 2500
const LOGIN_WINDOW_MS = 10 * 60_000
const LOGIN_LIMIT = 8
const COOKIE = 'cb_session'

const PALETTE = ['#e2b56a', '#6ecfbe', '#e39bb8', '#8eb4e8', '#f0a36b', '#c4b5fd']

const accounts = createAccountStore(STORE)
const presence = new Map()
const sockets = new Map()
const chats = new Map()
const typing = new Map()
const loginAttempts = new Map()

for (const chat of accounts.loadChats()) {
  if (chat?.id && Array.isArray(chat.members) && Array.isArray(chat.messages)) {
    chats.set(chat.id, {
      id: chat.id,
      members: chat.members,
      messages: chat.messages.slice(-MAX_MESSAGES),
      reads: chat.reads && typeof chat.reads === 'object' ? chat.reads : {},
    })
  }
}

function cleanName(raw) {
  const name = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
  return name.length >= 2 ? name : null
}

function cleanUsername(raw) {
  const username = String(raw ?? '').trim().toLowerCase()
  return /^[a-z0-9_]{3,20}$/.test(username) ? username : null
}

function cleanEmail(raw) {
  const email = String(raw ?? '').trim().toLowerCase()
  if (email.length < 6 || email.length > 254) return null
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

function cleanLogin(raw) {
  return cleanUsername(raw) || cleanEmail(raw)
}

function cleanPassword(raw) {
  const password = String(raw ?? '')
  return password.length >= 8 && password.length <= 128 ? password : null
}

function cleanText(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, MAX_TEXT)
}

function cleanColor(raw) {
  return PALETTE.includes(raw) ? raw : PALETTE[0]
}

function cleanId(raw) {
  const id = String(raw ?? '').trim()
  return /^[a-zA-Z0-9:_-]{3,80}$/.test(id) ? id : null
}

function chatKey(a, b) {
  return [a, b].sort().join(':')
}

function cookieValue(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return ''
}

function sessionFromRequest(req) {
  return accounts.readSession(cookieValue(req.headers.cookie, COOKIE))
}

function setSessionCookie(res, token) {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${accounts.sessionMaxAge}`,
  )
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`)
}

function tooManyLogins(ip) {
  const now = Date.now()
  const recent = (loginAttempts.get(ip) ?? []).filter((stamp) => now - stamp < LOGIN_WINDOW_MS)
  loginAttempts.set(ip, recent)
  return recent.length >= LOGIN_LIMIT
}

function noteLoginFailure(ip) {
  const recent = loginAttempts.get(ip) ?? []
  recent.push(Date.now())
  loginAttempts.set(ip, recent)
}

function publicPerson(person) {
  const live = presence.get(person.id)
  return {
    id: person.id,
    username: person.username,
    email: person.email || '',
    name: person.name,
    color: person.color,
    about: person.about || `@${person.username}`,
    online: Boolean(live?.socketIds.size),
  }
}

function personById(id) {
  const account = accounts.findById(id)
  return account ? publicPerson(account) : null
}

function getChat(a, b) {
  const id = chatKey(a, b)
  if (!chats.has(id)) {
    chats.set(id, { id, members: [a, b].sort(), messages: [], reads: {} })
  }
  return chats.get(id)
}

function persistChats() {
  accounts.saveChats([...chats.values()])
}

function pushMessage(chat, message) {
  chat.messages.push(message)
  if (chat.messages.length > MAX_MESSAGES) {
    chat.messages.splice(0, chat.messages.length - MAX_MESSAGES)
  }
  persistChats()
  return message
}

function lastMessage(chat) {
  return chat.messages.at(-1) ?? null
}

function unreadFor(chat, userId) {
  const readAt = chat.reads[userId] ?? 0
  return chat.messages.filter((message) => message.authorId !== userId && message.createdAt > readAt).length
}

function chatPreview(chat, userId) {
  const peerId = chat.members.find((id) => id !== userId)
  const peer = personById(peerId)
  const last = lastMessage(chat)
  if (!peer) return null
  return {
    id: chat.id,
    peer,
    lastText: last?.text ?? '',
    lastAt: last?.createdAt ?? 0,
    lastAuthorId: last?.authorId ?? '',
    unread: unreadFor(chat, userId),
  }
}

function chatsFor(userId) {
  return [...chats.values()]
    .filter((chat) => chat.members.includes(userId) && chat.messages.length)
    .map((chat) => chatPreview(chat, userId))
    .filter(Boolean)
    .sort((a, b) => b.lastAt - a.lastAt)
}

function contactsFor(userId) {
  return accounts
    .listAccounts()
    .filter((account) => account.id !== userId)
    .map((account) => publicPerson(account))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function emitToUser(userId, event, payload) {
  const live = presence.get(userId)
  if (!live) return
  for (const socketId of live.socketIds) io.to(socketId).emit(event, payload)
}

function broadcastDirectory() {
  for (const [userId, live] of presence) {
    if (!live.socketIds.size) continue
    emitToUser(userId, 'chat:directory', {
      chats: chatsFor(userId),
      contacts: contactsFor(userId),
    })
  }
}

function rateLimited(userId) {
  const live = presence.get(userId)
  if (!live) return true
  const now = Date.now()
  live.sentAt = live.sentAt.filter((stamp) => now - stamp < RATE_WINDOW_MS)
  if (live.sentAt.length >= RATE_LIMIT) return true
  live.sentAt.push(now)
  return false
}

function typingKey(chatId, userId) {
  return `${chatId}:${userId}`
}

function attachSocket(socket, account) {
  const previousId = sockets.get(socket.id)
  if (previousId && previousId !== account.id) detachSocket(socket)

  let live = presence.get(account.id)
  if (!live) {
    live = { socketIds: new Set(), sentAt: [] }
    presence.set(account.id, live)
  }
  live.socketIds.add(socket.id)
  sockets.set(socket.id, account.id)

  socket.emit('chat:ready', {
    you: publicPerson(account),
    chats: chatsFor(account.id),
    contacts: contactsFor(account.id),
  })
  broadcastDirectory()
}

function detachSocket(socket) {
  const userId = sockets.get(socket.id)
  sockets.delete(socket.id)
  if (!userId) return
  const live = presence.get(userId)
  live?.socketIds.delete(socket.id)
  if (live && live.socketIds.size === 0) presence.delete(userId)
  broadcastDirectory()
}

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '16kb' }))

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    online: [...presence.values()].filter((live) => live.socketIds.size).length,
    accounts: accounts.listAccounts().length,
  })
})

app.get('/api/me', (req, res) => {
  const account = sessionFromRequest(req)
  res.json({ you: account ? publicPerson(account) : null, palette: PALETTE })
})

app.post('/api/signup', (req, res) => {
  const username = cleanUsername(req.body?.username)
  const email = cleanEmail(req.body?.email)
  const name = cleanName(req.body?.name)
  const password = cleanPassword(req.body?.password)
  if (!username) {
    res.status(400).json({ error: 'Use a username with 3 to 20 letters, numbers, or underscores.' })
    return
  }
  if (!email) {
    res.status(400).json({ error: 'Enter a valid email address.' })
    return
  }
  if (!name) {
    res.status(400).json({ error: 'Use a display name with at least 2 characters.' })
    return
  }
  if (!password) {
    res.status(400).json({ error: 'Use a password with at least 8 characters.' })
    return
  }

  try {
    const account = accounts.createAccount({
      username,
      email,
      name,
      color: cleanColor(req.body?.color),
      password,
    })
    setSessionCookie(res, accounts.createSession(account.id))
    res.status(201).json({ you: publicPerson(account) })
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Could not create that account.' })
  }
})

app.post('/api/login', (req, res) => {
  const ip = req.ip || 'unknown'
  if (tooManyLogins(ip)) {
    res.status(429).json({ error: 'Too many login attempts. Try again in a few minutes.' })
    return
  }
  const identifier = cleanLogin(req.body?.username)
  const password = String(req.body?.password ?? '')
  const account = identifier && password ? accounts.verifyLogin(identifier, password) : null
  if (!account) {
    noteLoginFailure(ip)
    res.status(401).json({ error: 'Username, email, or password is wrong.' })
    return
  }
  loginAttempts.delete(ip)
  setSessionCookie(res, accounts.createSession(account.id))
  res.json({ you: publicPerson(account) })
})

app.post('/api/logout', (req, res) => {
  accounts.deleteSession(cookieValue(req.headers.cookie, COOKIE))
  clearSessionCookie(res)
  res.json({ ok: true })
})

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST))
  app.get(/^(?!\/api\/|\/socket\.io).*/, (_req, res) => {
    res.sendFile(path.join(DIST, 'index.html'))
  })
}

const server = http.createServer(app)
const io = new Server(server, {
  cors: { origin: true, credentials: true },
})

io.on('connection', (socket) => {
  socket.emit('chat:hello', { palette: PALETTE })
  const account = accounts.readSession(cookieValue(socket.handshake.headers.cookie, COOKIE))
  if (account) attachSocket(socket, account)

  socket.on('chat:open', (payload = {}) => {
    const userId = sockets.get(socket.id)
    const peerId = cleanId(payload.peerId)
    const user = userId ? personById(userId) : null
    const peer = peerId ? personById(peerId) : null
    if (!user || !peer || peer.id === user.id) return

    const chat = getChat(user.id, peer.id)
    chat.reads[user.id] = Date.now()
    let changed = false
    for (const message of chat.messages) {
      if (message.authorId !== user.id && message.status !== 'read') {
        message.status = 'read'
        changed = true
        emitToUser(message.authorId, 'chat:status', {
          chatId: chat.id,
          messageId: message.id,
          status: 'read',
        })
      }
    }
    if (changed) persistChats()

    socket.emit('chat:thread', {
      chatId: chat.id,
      peer,
      messages: chat.messages,
    })
    emitToUser(user.id, 'chat:directory', {
      chats: chatsFor(user.id),
      contacts: contactsFor(user.id),
    })
  })

  socket.on('chat:send', (payload = {}) => {
    const userId = sockets.get(socket.id)
    const user = userId ? personById(userId) : null
    const peerId = cleanId(payload.peerId)
    const peer = peerId ? personById(peerId) : null
    const text = cleanText(payload.text)
    if (!user || !peer || peer.id === user.id || !text) return
    if (rateLimited(user.id)) {
      socket.emit('chat:error', { message: 'Slow down a little. The chat can keep up.' })
      return
    }

    const chat = getChat(user.id, peer.id)
    typing.delete(typingKey(chat.id, user.id))
    const delivered = Boolean(presence.get(peer.id)?.socketIds.size)
    const message = pushMessage(chat, {
      id: crypto.randomUUID(),
      chatId: chat.id,
      authorId: user.id,
      text,
      createdAt: Date.now(),
      status: delivered ? 'delivered' : 'sent',
    })
    chat.reads[user.id] = message.createdAt
    persistChats()

    emitToUser(user.id, 'chat:message', message)
    emitToUser(peer.id, 'chat:message', message)
    emitToUser(peer.id, 'chat:typing', { chatId: chat.id, peerId: user.id, isTyping: false })
    broadcastDirectory()
  })

  socket.on('chat:typing', (payload = {}) => {
    const userId = sockets.get(socket.id)
    const peerId = cleanId(payload.peerId)
    if (!userId || !peerId || !personById(peerId)) return
    const chat = getChat(userId, peerId)
    const key = typingKey(chat.id, userId)
    if (payload.isTyping) typing.set(key, Date.now())
    else typing.delete(key)
    emitToUser(peerId, 'chat:typing', {
      chatId: chat.id,
      peerId: userId,
      isTyping: Boolean(payload.isTyping),
    })
  })

  socket.on('disconnect', () => detachSocket(socket))
})

setInterval(() => {
  const now = Date.now()
  for (const [key, at] of typing) {
    if (now - at > TYPING_TTL_MS) typing.delete(key)
  }
}, 1000)

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Chatterbox Live listening on http://127.0.0.1:${PORT}`)
})
