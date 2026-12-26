import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { io } from 'socket.io-client'

const PROFILE_KEY = 'chatterbox.profile'
const SESSION_KEY = 'chatterbox.session'

export function loadProfile() {
  try {
    return JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null')
  } catch {
    return null
  }
}

function sessionId() {
  const existing = sessionStorage.getItem(SESSION_KEY)
  if (existing) return existing
  const next = `user-${crypto.randomUUID()}`
  sessionStorage.setItem(SESSION_KEY, next)
  return next
}

export function useChat() {
  const socketRef = useRef(null)
  const openPeerRef = useRef(null)
  const youRef = useRef(null)
  const [connected, setConnected] = useState(false)
  const [palette, setPalette] = useState([])
  const [you, setYou] = useState(null)
  const [chats, setChats] = useState([])
  const [contacts, setContacts] = useState([])
  const [peer, setPeer] = useState(null)
  const [messages, setMessages] = useState([])
  const [typingPeerId, setTypingPeerId] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    openPeerRef.current = peer?.id ?? null
  }, [peer])

  useEffect(() => {
    youRef.current = you
  }, [you])

  useEffect(() => {
    const socket = io({ path: '/socket.io' })
    socketRef.current = socket

    socket.on('connect', () => {
      setConnected(true)
      const saved = (() => {
        try {
          return JSON.parse(sessionStorage.getItem('chatterbox.active') || 'null')
        } catch {
          return null
        }
      })()
      if (saved?.name) {
        socket.emit('chat:join', { ...saved, clientId: sessionId() })
      }
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('chat:hello', (payload) => setPalette(payload.palette ?? []))
    socket.on('chat:ready', (payload) => {
      setYou(payload.you)
      setChats(payload.chats ?? [])
      setContacts(payload.contacts ?? [])
      setError('')
    })
    socket.on('chat:directory', (payload) => {
      setChats(payload.chats ?? [])
      setContacts(payload.contacts ?? [])
      setPeer((current) => {
        if (!current) return current
        return payload.contacts?.find((person) => person.id === current.id) ?? current
      })
    })
    socket.on('chat:thread', (payload) => {
      setPeer(payload.peer)
      setMessages(payload.messages ?? [])
      setTypingPeerId('')
    })
    socket.on('chat:message', (message) => {
      const openPeer = openPeerRef.current
      const youId = youRef.current?.id
      const belongs = Boolean(openPeer && youId && message.chatId === [youId, openPeer].sort().join(':'))
      if (belongs) {
        setMessages((current) => {
          if (current.some((item) => item.id === message.id)) return current
          return [...current, message]
        })
        if (message.authorId === openPeer) {
          socket.emit('chat:open', { peerId: openPeer })
        }
      }
    })
    socket.on('chat:status', (payload) => {
      setMessages((current) =>
        current.map((message) =>
          message.id === payload.messageId ? { ...message, status: payload.status } : message,
        ),
      )
    })
    socket.on('chat:typing', (payload) => {
      if (payload.peerId !== openPeerRef.current) return
      setTypingPeerId(payload.isTyping ? payload.peerId : '')
    })
    socket.on('chat:error', (payload) => setError(payload.message || 'Something went quiet.'))

    return () => socket.close()
  }, [])

  const join = useCallback((profile) => {
    const next = { ...profile, clientId: sessionId() }
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ name: profile.name, color: profile.color }))
    sessionStorage.setItem('chatterbox.active', JSON.stringify({ name: profile.name, color: profile.color }))
    socketRef.current?.emit('chat:join', next)
  }, [])

  const openChat = useCallback((peerId) => {
    socketRef.current?.emit('chat:open', { peerId })
  }, [])

  const closeChat = useCallback(() => {
    setPeer(null)
    setMessages([])
    setTypingPeerId('')
  }, [])

  const send = useCallback((text) => {
    if (!openPeerRef.current) return
    socketRef.current?.emit('chat:send', { peerId: openPeerRef.current, text })
  }, [])

  const setTypingState = useCallback((isTyping) => {
    if (!openPeerRef.current) return
    socketRef.current?.emit('chat:typing', { peerId: openPeerRef.current, isTyping })
  }, [])

  const typingLabel = useMemo(() => {
    if (!typingPeerId || typingPeerId !== peer?.id) return ''
    return 'typing…'
  }, [typingPeerId, peer])

  return {
    connected,
    palette,
    you,
    chats,
    contacts,
    peer,
    messages,
    typingLabel,
    error,
    join,
    openChat,
    closeChat,
    send,
    setTypingState,
    clearError: () => setError(''),
  }
}
