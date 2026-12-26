import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { io } from 'socket.io-client'

async function readJson(response) {
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error || 'Something went quiet.')
  return payload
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
  const [booting, setBooting] = useState(true)

  useEffect(() => {
    openPeerRef.current = peer?.id ?? null
  }, [peer])

  useEffect(() => {
    youRef.current = you
  }, [you])

  const resetChat = useCallback(() => {
    setYou(null)
    setChats([])
    setContacts([])
    setPeer(null)
    setMessages([])
    setTypingPeerId('')
  }, [])

  const reconnect = useCallback(() => {
    const socket = socketRef.current
    if (!socket) return
    socket.disconnect()
    socket.connect()
  }, [])

  useEffect(() => {
    const socket = io({ path: '/socket.io', withCredentials: true })
    socketRef.current = socket

    socket.on('connect', async () => {
      setConnected(true)
      try {
        const response = await fetch('/api/me', { credentials: 'include' })
        const payload = await response.json().catch(() => ({}))
        if (!payload.you) {
          setYou(null)
          setBooting(false)
        }
      } catch {
        setBooting(false)
      }
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('chat:hello', (payload) => setPalette(payload.palette ?? []))
    socket.on('chat:ready', (payload) => {
      setYou(payload.you)
      setChats(payload.chats ?? [])
      setContacts(payload.contacts ?? [])
      setError('')
      setBooting(false)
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

  const enter = useCallback(async (path, body) => {
    setError('')
    try {
      await readJson(await fetch(path, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }))
      reconnect()
    } catch (err) {
      setError(err.message)
    }
  }, [reconnect])

  const signup = useCallback((profile) => enter('/api/signup', profile), [enter])
  const login = useCallback((credentials) => enter('/api/login', credentials), [enter])

  const logout = useCallback(async () => {
    await fetch('/api/logout', { method: 'POST', credentials: 'include' })
    resetChat()
    reconnect()
  }, [reconnect, resetChat])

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
    booting,
    palette,
    you,
    chats,
    contacts,
    peer,
    messages,
    typingLabel,
    error,
    signup,
    login,
    logout,
    openChat,
    closeChat,
    send,
    setTypingState,
    clearError: () => setError(''),
  }
}
