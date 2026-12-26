import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { Server } from 'socket.io'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT) || 3001
const MAX_MESSAGES = 200
const MAX_TEXT = 2000
const MAX_NAME = 24
const RATE_WINDOW_MS = 10_000
const RATE_LIMIT = 12
const TYPING_TTL_MS = 2500

const PALETTE = ['#e2b56a', '#6ecfbe', '#e39bb8', '#8eb4e8', '#f0a36b', '#c4b5fd']

const DEMOS = [
  {
    id: 'demo-mira',
    name: 'Mira',
    color: '#6ecfbe',
    about: 'Designing the quiet details',
    replies: [
      'Got it. Send the next part whenever you are ready.',
      'That reads clearly. I would keep the spacing a little tighter on mobile.',
      'Nice. I am here if you want to keep going.',
    ],
  },
  {
    id: 'demo-leo',
    name: 'Leo',
    color: '#8eb4e8',
    about: 'Usually around after hours',
    replies: [
      'Heard. I will look at this in a minute.',
      'Makes sense. Want me to check the other screen too?',
      'Okay. Talk soon.',
    ],
  },
  {
    id: 'demo-nova',
    name: 'Nova',
    color: '#e39bb8',
    about: 'Shipping small things daily',
    replies: [
      'Noted. I saved that.',
      'Good call. Let me know when it is ready to try.',
      'On it.',
    ],
  },
]

const demoById = new Map(DEMOS.map((demo) => [demo.id, demo]))
const users = new Map()
const sockets = new Map()
const chats = new Map()
const typing = new Map()

function cleanName(raw) {
  const name = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
  return name.length >= 2 ? name : null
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

function publicPerson(person) {
  return {
    id: person.id,
    name: person.name,
    color: person.color,
    about: person.about ?? '',
    online: Boolean(person.online),
    demo: Boolean(person.demo),
  }
}

function personById(id) {
  if (demoById.has(id)) {
    return { ...demoById.get(id), online: true, demo: true }
  }
  const user = users.get(id)
  if (!user) return null
  return { ...user, online: Boolean(user.socketId), demo: false }
}

function getChat(a, b) {
  const id = chatKey(a, b)
  if (!chats.has(id)) {
    chats.set(id, { id, members: [a, b].sort(), messages: [], reads: {} })
  }
  return chats.get(id)
}

function pushMessage(chat, message) {
  chat.messages.push(message)
  if (chat.messages.length > MAX_MESSAGES) {
    chat.messages.splice(0, chat.messages.length - MAX_MESSAGES)
  }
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
    peer: publicPerson(peer),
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
  const people = [
    ...DEMOS.map((demo) => publicPerson({ ...demo, online: true, demo: true })),
    ...[...users.values()]
      .filter((user) => user.id !== userId && user.socketId)
      .map((user) => publicPerson({ ...user, online: true })),
  ]
  return people.sort((a, b) => a.name.localeCompare(b.name))
}

function emitToUser(userId, event, payload) {
  const user = users.get(userId)
  if (user?.socketId) io.to(user.socketId).emit(event, payload)
}

function broadcastDirectory() {
  for (const user of users.values()) {
    if (!user.socketId) continue
    emitToUser(user.id, 'chat:directory', {
      chats: chatsFor(user.id),
      contacts: contactsFor(user.id),
    })
  }
}

function seedStarterChats(user) {
  const mira = getChat(user.id, 'demo-mira')
  if (!mira.messages.length) {
    const now = Date.now()
    pushMessage(mira, {
      id: crypto.randomUUID(),
      chatId: mira.id,
      authorId: 'demo-mira',
      text: 'Hey, are you free for a quick chat later?',
      createdAt: now - 18 * 60_000,
      status: 'read',
    })
    pushMessage(mira, {
      id: crypto.randomUUID(),
      chatId: mira.id,
      authorId: user.id,
      text: 'Yes. Message me here whenever you want.',
      createdAt: now - 16 * 60_000,
      status: 'read',
    })
    mira.reads[user.id] = now
    mira.reads['demo-mira'] = now
  }

  const leo = getChat(user.id, 'demo-leo')
  if (!leo.messages.length) {
    const now = Date.now()
    pushMessage(leo, {
      id: crypto.randomUUID(),
      chatId: leo.id,
      authorId: 'demo-leo',
      text: 'Open a second tab with another name if you want to try a live conversation.',
      createdAt: now - 7 * 60_000,
      status: 'delivered',
    })
  }
}

function rateLimited(user) {
  const now = Date.now()
  user.sentAt = user.sentAt.filter((stamp) => now - stamp < RATE_WINDOW_MS)
  if (user.sentAt.length >= RATE_LIMIT) return true
  user.sentAt.push(now)
  return false
}

function typingKey(chatId, userId) {
  return `${chatId}:${userId}`
}

const app = express()
app.disable('x-powered-by')
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, online: [...users.values()].filter((user) => user.socketId).length })
})

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST))
  app.get(/^(?!\/api\/|\/socket\.io).*/, (_req, res) => {
    res.sendFile(path.join(DIST, 'index.html'))
  })
}

const server = http.createServer(app)
const io = new Server(server, {
  cors: { origin: true },
})

io.on('connection', (socket) => {
  socket.emit('chat:hello', { palette: PALETTE })

  socket.on('chat:join', (payload = {}) => {
    const name = cleanName(payload.name)
    const clientId = cleanId(payload.clientId) || `user-${crypto.randomUUID()}`
    if (!name) {
      socket.emit('chat:error', { message: 'Use a name with at least 2 characters.' })
      return
    }
    if (demoById.has(clientId)) {
      socket.emit('chat:error', { message: 'That name is reserved. Try another one.' })
      return
    }

    const existing = users.get(clientId)
    if (existing?.socketId && existing.socketId !== socket.id) {
      io.sockets.sockets.get(existing.socketId)?.disconnect(true)
    }

    const user = {
      id: clientId,
      name,
      color: cleanColor(payload.color),
      about: 'Available',
      socketId: socket.id,
      sentAt: existing?.sentAt ?? [],
    }
    users.set(clientId, user)
    sockets.set(socket.id, clientId)
    seedStarterChats(user)

    socket.emit('chat:ready', {
      you: publicPerson({ ...user, online: true }),
      chats: chatsFor(user.id),
      contacts: contactsFor(user.id),
    })
    broadcastDirectory()
  })

  socket.on('chat:open', (payload = {}) => {
    const userId = sockets.get(socket.id)
    const peerId = cleanId(payload.peerId)
    const user = userId ? users.get(userId) : null
    const peer = peerId ? personById(peerId) : null
    if (!user || !peer || peer.id === user.id) return

    const chat = getChat(user.id, peer.id)
    chat.reads[user.id] = Date.now()
    for (const message of chat.messages) {
      if (message.authorId !== user.id && message.status !== 'read') {
        message.status = 'read'
        emitToUser(message.authorId, 'chat:status', {
          chatId: chat.id,
          messageId: message.id,
          status: 'read',
        })
      }
    }

    socket.emit('chat:thread', {
      chatId: chat.id,
      peer: publicPerson(peer),
      messages: chat.messages,
    })
    emitToUser(user.id, 'chat:directory', {
      chats: chatsFor(user.id),
      contacts: contactsFor(user.id),
    })
  })

  socket.on('chat:send', (payload = {}) => {
    const userId = sockets.get(socket.id)
    const user = userId ? users.get(userId) : null
    const peerId = cleanId(payload.peerId)
    const peer = peerId ? personById(peerId) : null
    const text = cleanText(payload.text)
    if (!user || !peer || peer.id === user.id || !text) return
    if (rateLimited(user)) {
      socket.emit('chat:error', { message: 'Slow down a little. The chat can keep up.' })
      return
    }

    const chat = getChat(user.id, peer.id)
    typing.delete(typingKey(chat.id, user.id))
    const delivered = peer.demo || Boolean(users.get(peer.id)?.socketId)
    const message = pushMessage(chat, {
      id: crypto.randomUUID(),
      chatId: chat.id,
      authorId: user.id,
      text,
      createdAt: Date.now(),
      status: delivered ? 'delivered' : 'sent',
    })
    chat.reads[user.id] = message.createdAt

    emitToUser(user.id, 'chat:message', message)
    if (!peer.demo) {
      emitToUser(peer.id, 'chat:message', message)
      emitToUser(peer.id, 'chat:typing', { chatId: chat.id, peerId: user.id, isTyping: false })
    }
    broadcastDirectory()

    if (peer.demo) {
      const demo = demoById.get(peer.id)
      const replyText = demo.replies[chat.messages.length % demo.replies.length]
      setTimeout(() => {
        if (!users.get(user.id)?.socketId) return
        const reply = pushMessage(chat, {
          id: crypto.randomUUID(),
          chatId: chat.id,
          authorId: peer.id,
          text: replyText,
          createdAt: Date.now(),
          status: 'delivered',
        })
        emitToUser(user.id, 'chat:typing', { chatId: chat.id, peerId: peer.id, isTyping: false })
        emitToUser(user.id, 'chat:message', reply)
        broadcastDirectory()
      }, 1100)
      emitToUser(user.id, 'chat:typing', { chatId: chat.id, peerId: peer.id, isTyping: true })
    }
  })

  socket.on('chat:typing', (payload = {}) => {
    const userId = sockets.get(socket.id)
    const user = userId ? users.get(userId) : null
    const peerId = cleanId(payload.peerId)
    if (!user || !peerId || demoById.has(peerId)) return
    const chat = getChat(user.id, peerId)
    const key = typingKey(chat.id, user.id)
    if (payload.isTyping) typing.set(key, Date.now())
    else typing.delete(key)
    emitToUser(peerId, 'chat:typing', {
      chatId: chat.id,
      peerId: user.id,
      isTyping: Boolean(payload.isTyping),
    })
  })

  socket.on('disconnect', () => {
    const userId = sockets.get(socket.id)
    sockets.delete(socket.id)
    if (!userId) return
    const user = users.get(userId)
    if (user?.socketId === socket.id) user.socketId = null
    broadcastDirectory()
  })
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
