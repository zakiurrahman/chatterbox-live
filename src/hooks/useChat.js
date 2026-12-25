import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { io } from 'socket.io-client'

const STORAGE_KEY = 'chatterbox.profile'

export function loadProfile() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
  } catch {
    return null
  }
}

export function saveProfile(profile) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profile))
}

export function useChat() {
  const socketRef = useRef(null)
  const roomIdRef = useRef(null)
  const youRef = useRef(null)
  const [connected, setConnected] = useState(false)
  const [rooms, setRooms] = useState([])
  const [palette, setPalette] = useState([])
  const [you, setYou] = useState(null)
  const [room, setRoom] = useState(null)
  const [messages, setMessages] = useState([])
  const [people, setPeople] = useState([])
  const [typing, setTyping] = useState([])
  const [online, setOnline] = useState(0)
  const [error, setError] = useState('')
  const [unread, setUnread] = useState({})

  useEffect(() => {
    roomIdRef.current = room?.id ?? null
  }, [room])

  useEffect(() => {
    youRef.current = you
  }, [you])

  useEffect(() => {
    const socket = io({ path: '/socket.io' })
    socketRef.current = socket

    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('chat:hello', (payload) => {
      setRooms(payload.rooms ?? [])
      setPalette(payload.palette ?? [])
    })
    socket.on('chat:ready', (payload) => {
      setYou(payload.you)
      setRoom(payload.room)
      setMessages(payload.messages ?? [])
      setPeople(payload.people ?? [])
      setTyping(payload.typing ?? [])
      setOnline(payload.online ?? 0)
      setError('')
    })
    socket.on('chat:state', (payload) => {
      setYou(payload.you)
      setRoom(payload.room)
      setMessages(payload.messages ?? [])
      setPeople(payload.people ?? [])
      setTyping(payload.typing ?? [])
      setOnline(payload.online ?? 0)
      setUnread((current) => ({ ...current, [payload.room.id]: 0 }))
    })
    socket.on('chat:message', (message) => {
      if (message.roomId && roomIdRef.current && message.roomId !== roomIdRef.current) return
      setMessages((current) => {
        if (current.some((item) => item.id === message.id)) return current
        return [...current, message]
      })
    })
    socket.on('chat:activity', (payload) => {
      if (!youRef.current || !payload.roomId || payload.roomId === roomIdRef.current) return
      setUnread((counts) => ({
        ...counts,
        [payload.roomId]: (counts[payload.roomId] ?? 0) + 1,
      }))
    })
    socket.on('chat:presence', (payload) => {
      setPeople(payload.people ?? [])
      setTyping(payload.typing ?? [])
      if (typeof payload.online === 'number') setOnline(payload.online)
    })
    socket.on('chat:react', (payload) => {
      setMessages((current) =>
        current.map((message) =>
          message.id === payload.messageId ? { ...message, reactions: payload.reactions } : message,
        ),
      )
    })
    socket.on('chat:online', (payload) => setOnline(payload.online ?? 0))
    socket.on('chat:error', (payload) => setError(payload.message || 'Something went quiet.'))

    return () => socket.close()
  }, [])

  const join = useCallback((profile) => {
    saveProfile(profile)
    socketRef.current?.emit('chat:join', profile)
  }, [])

  const switchRoom = useCallback((roomId) => {
    socketRef.current?.emit('chat:switch', { roomId })
  }, [])

  const send = useCallback((text) => {
    socketRef.current?.emit('chat:message', { text })
  }, [])

  const setTypingState = useCallback((isTyping) => {
    socketRef.current?.emit('chat:typing', { isTyping })
  }, [])

  const react = useCallback((messageId, emoji) => {
    socketRef.current?.emit('chat:react', { messageId, emoji })
  }, [])

  const typingLabel = useMemo(() => {
    const others = typing.filter((name) => name !== you?.name)
    if (others.length === 0) return ''
    if (others.length === 1) return `${others[0]} is writing`
    if (others.length === 2) return `${others[0]} and ${others[1]} are writing`
    return 'Several people are writing'
  }, [typing, you])

  return {
    connected,
    rooms,
    palette,
    you,
    room,
    messages,
    people,
    typingLabel,
    online,
    error,
    unread,
    join,
    switchRoom,
    send,
    setTypingState,
    react,
    clearError: () => setError(''),
  }
}
