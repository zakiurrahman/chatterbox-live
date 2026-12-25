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
const MAX_TEXT = 1000
const MAX_NAME = 24
const RATE_WINDOW_MS = 10_000
const RATE_LIMIT = 8
const TYPING_TTL_MS = 2200

const PALETTE = ['#e2b56a', '#6ecfbe', '#e39bb8', '#8eb4e8', '#f0a36b', '#c4b5fd']

const ROOMS = [
  {
    id: 'lobby',
    name: 'The Lobby',
    topic: 'Drop in. Say hello. Stay a while.',
    accent: '#e2b56a',
  },
  {
    id: 'studio',
    name: 'Studio Floor',
    topic: 'Work in progress, process, and craft.',
    accent: '#6ecfbe',
  },
  {
    id: 'afterhours',
    name: 'After Hours',
    topic: 'Late thoughts, music, and nothing urgent.',
    accent: '#e39bb8',
  },
  {
    id: 'build',
    name: 'Build Log',
    topic: 'What shipped, what broke, what you learned.',
    accent: '#8eb4e8',
  },
]

const roomIds = new Set(ROOMS.map((room) => room.id))

function seed(roomId, author, color, text, minutesAgo) {
  return {
    id: crypto.randomUUID(),
    roomId,
    kind: 'chat',
    author,
    color,
    text,
    createdAt: Date.now() - minutesAgo * 60_000,
    reactions: {},
    seeded: true,
  }
}

const rooms = new Map(
  ROOMS.map((room) => [
    room.id,
    {
      ...room,
      messages: [],
      typing: new Map(),
    },
  ]),
)

rooms.get('lobby').messages.push(
  seed('lobby', 'Mira', '#6ecfbe', 'Welcome in. This room is live — open a second tab if you want to talk to yourself.', 42),
  seed('lobby', 'Leo', '#8eb4e8', 'I came for the quiet lobby light. Stayed for the conversation.', 28),
  seed('lobby', 'Nova', '#e39bb8', 'Anyone else treating this like a late studio hangout?', 11),
)

rooms.get('studio').messages.push(
  seed('studio', 'Mira', '#6ecfbe', 'Working on a type scale that still feels human at 320px.', 36),
  seed('studio', 'Nova', '#e39bb8', 'Show the drafts. Unfinished work belongs on the floor.', 19),
)

rooms.get('afterhours').messages.push(
  seed('afterhours', 'Leo', '#8eb4e8', 'Low lights, one good record, no deadlines in this room.', 54),
  seed('afterhours', 'Mira', '#6ecfbe', 'If you are still here, you already made the right call.', 16),
)

rooms.get('build').messages.push(
  seed('build', 'Nova', '#e39bb8', 'Shipped the join flow. Next is making the empty state feel like an invitation.', 47),
  seed('build', 'Leo', '#8eb4e8', 'Broken once, learned twice. Leave the note here so it does not vanish.', 9),
)

const users = new Map()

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

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    color: user.color,
    roomId: user.roomId,
  }
}

function peopleIn(roomId) {
  return [...users.values()].filter((user) => user.roomId === roomId).map(publicUser)
}

function typingIn(roomId) {
  const room = rooms.get(roomId)
  const now = Date.now()
  const names = []
  for (const [userId, entry] of room.typing) {
    if (now - entry.at > TYPING_TTL_MS) {
      room.typing.delete(userId)
      continue
    }
    names.push(entry.name)
  }
  return names
}

function roomState(roomId) {
  const room = rooms.get(roomId)
  return {
    room: {
      id: room.id,
      name: room.name,
      topic: room.topic,
      accent: room.accent,
    },
    messages: room.messages,
    people: peopleIn(roomId),
    typing: typingIn(roomId),
  }
}

function pushMessage(roomId, message) {
  const room = rooms.get(roomId)
  room.messages.push(message)
  if (room.messages.length > MAX_MESSAGES) {
    room.messages.splice(0, room.messages.length - MAX_MESSAGES)
  }
  return message
}

function rateLimited(user) {
  const now = Date.now()
  user.sentAt = user.sentAt.filter((stamp) => now - stamp < RATE_WINDOW_MS)
  if (user.sentAt.length >= RATE_LIMIT) return true
  user.sentAt.push(now)
  return false
}

function emitRoom(io, roomId, event, payload) {
  io.to(roomId).emit(event, payload)
}

const app = express()
app.disable('x-powered-by')
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: ROOMS.length, online: users.size })
})
app.get('/api/rooms', (_req, res) => {
  res.json(
    ROOMS.map((room) => ({
      ...room,
      people: peopleIn(room.id).length,
      lastMessage: rooms.get(room.id).messages.at(-1)?.text ?? '',
    })),
  )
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
  socket.emit('chat:hello', {
    rooms: ROOMS,
    palette: PALETTE,
  })

  socket.on('chat:join', (payload = {}) => {
    if (users.has(socket.id)) return
    const name = cleanName(payload.name)
    const roomId = roomIds.has(payload.roomId) ? payload.roomId : 'lobby'
    if (!name) {
      socket.emit('chat:error', { message: 'Use a name with at least 2 characters.' })
      return
    }

    const user = {
      id: socket.id,
      name,
      color: cleanColor(payload.color),
      roomId,
      sentAt: [],
    }
    users.set(socket.id, user)
    socket.join(roomId)

    socket.emit('chat:ready', {
      you: publicUser(user),
      ...roomState(roomId),
      online: users.size,
    })
    emitRoom(io, roomId, 'chat:presence', {
      people: peopleIn(roomId),
      typing: typingIn(roomId),
      online: users.size,
    })
    io.emit('chat:online', { online: users.size })
  })

  socket.on('chat:switch', (payload = {}) => {
    const user = users.get(socket.id)
    const roomId = roomIds.has(payload.roomId) ? payload.roomId : null
    if (!user || !roomId || user.roomId === roomId) return

    const previous = user.roomId
    socket.leave(previous)
    rooms.get(previous).typing.delete(user.id)
    emitRoom(io, previous, 'chat:presence', {
      people: peopleIn(previous),
      typing: typingIn(previous),
      online: users.size,
    })

    user.roomId = roomId
    socket.join(roomId)
    socket.emit('chat:state', {
      you: publicUser(user),
      ...roomState(roomId),
      online: users.size,
    })
    emitRoom(io, roomId, 'chat:presence', {
      people: peopleIn(roomId),
      typing: typingIn(roomId),
      online: users.size,
    })
  })

  socket.on('chat:message', (payload = {}) => {
    const user = users.get(socket.id)
    if (!user) return
    const text = cleanText(payload.text)
    if (!text) return
    if (rateLimited(user)) {
      socket.emit('chat:error', { message: 'Slow down a little — the room can keep up.' })
      return
    }

    rooms.get(user.roomId).typing.delete(user.id)
    const message = pushMessage(user.roomId, {
      id: crypto.randomUUID(),
      roomId: user.roomId,
      kind: 'chat',
      authorId: user.id,
      author: user.name,
      color: user.color,
      text,
      createdAt: Date.now(),
      reactions: {},
    })
    emitRoom(io, user.roomId, 'chat:message', message)
    io.emit('chat:activity', { roomId: user.roomId, messageId: message.id })
    emitRoom(io, user.roomId, 'chat:presence', {
      people: peopleIn(user.roomId),
      typing: typingIn(user.roomId),
      online: users.size,
    })
  })

  socket.on('chat:typing', (payload = {}) => {
    const user = users.get(socket.id)
    if (!user) return
    const room = rooms.get(user.roomId)
    if (payload.isTyping) {
      room.typing.set(user.id, { name: user.name, at: Date.now() })
    } else {
      room.typing.delete(user.id)
    }
    socket.to(user.roomId).emit('chat:presence', {
      people: peopleIn(user.roomId),
      typing: typingIn(user.roomId),
      online: users.size,
    })
  })

  socket.on('chat:react', (payload = {}) => {
    const user = users.get(socket.id)
    if (!user) return
    const emoji = String(payload.emoji ?? '')
    if (!['✦', '♡', '🔥', '👏', '😂'].includes(emoji)) return
    const room = rooms.get(user.roomId)
    const message = room.messages.find((item) => item.id === payload.messageId && item.kind === 'chat')
    if (!message) return

    const current = new Set(message.reactions[emoji] ?? [])
    if (current.has(user.id)) current.delete(user.id)
    else current.add(user.id)

    if (current.size === 0) delete message.reactions[emoji]
    else message.reactions[emoji] = [...current]

    emitRoom(io, user.roomId, 'chat:react', {
      messageId: message.id,
      reactions: message.reactions,
    })
  })

  socket.on('disconnect', () => {
    const user = users.get(socket.id)
    if (!user) return
    users.delete(socket.id)
    rooms.get(user.roomId).typing.delete(user.id)
    emitRoom(io, user.roomId, 'chat:presence', {
      people: peopleIn(user.roomId),
      typing: typingIn(user.roomId),
      online: users.size,
    })
    io.emit('chat:online', { online: users.size })
  })
})

setInterval(() => {
  for (const room of rooms.values()) {
    const before = room.typing.size
    typingIn(room.id)
    if (room.typing.size !== before) {
      emitRoom(io, room.id, 'chat:presence', {
        people: peopleIn(room.id),
        typing: typingIn(room.id),
        online: users.size,
      })
    }
  }
}, 1000)

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Chatterbox Live listening on http://127.0.0.1:${PORT}`)
})
