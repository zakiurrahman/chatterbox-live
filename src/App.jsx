import { useEffect, useMemo, useRef, useState } from 'react'
import { loadProfile, useChat } from './hooks/useChat.js'

function initials(name) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

function formatTime(stamp) {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(stamp)
}

function formatListTime(stamp) {
  if (!stamp) return ''
  const date = new Date(stamp)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return formatTime(stamp)
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(stamp)
}

function formatDay(stamp) {
  const date = new Date(stamp)
  const now = new Date()
  const yesterday = new Date()
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === now.toDateString()) return 'Today'
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(stamp)
}

function Avatar({ name, color, size = 'md' }) {
  return (
    <span className={`avatar avatar-${size}`} style={{ background: color }} aria-hidden="true">
      {initials(name)}
    </span>
  )
}

function Ticks({ status }) {
  if (!status) return null
  return (
    <span className={`ticks ${status === 'read' ? 'read' : ''}`} aria-label={status}>
      {status === 'sent' ? '✓' : '✓✓'}
    </span>
  )
}

function Atmosphere() {
  return (
    <div className="atmosphere" aria-hidden="true">
      <div className="orb orb-gold" />
      <div className="orb orb-mint" />
      <div className="orb orb-rose" />
      <div className="grain" />
      <div className="vignette" />
    </div>
  )
}

function Welcome({ palette, connected, error, onJoin }) {
  const saved = loadProfile()
  const [name, setName] = useState(saved?.name ?? '')
  const [color, setColor] = useState(saved?.color ?? palette[0] ?? '#e2b56a')

  useEffect(() => {
    if (palette.length && !palette.includes(color)) setColor(palette[0])
  }, [palette, color])

  function submit(event) {
    event.preventDefault()
    onJoin({ name: name.trim(), color })
  }

  return (
    <main className="join">
      <section className="join-card">
        <div className="join-copy">
          <p className="eyebrow">
            <span className={`live-dot ${connected ? 'on' : ''}`} />
            {connected ? 'Chats are open' : 'Connecting'}
          </p>
          <h1>
            Chatterbox
            <em>Live</em>
          </h1>
          <p className="lede">
            A late-night messenger for private conversations. Pick a name, choose a color, and start chatting.
          </p>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="display-name">What should people call you?</label>
          <input
            id="display-name"
            maxLength={24}
            placeholder="Your name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <div className="swatches" role="group" aria-label="Profile color">
            {(palette.length ? palette : ['#e2b56a']).map((swatch) => (
              <button
                key={swatch}
                type="button"
                className={color === swatch ? 'selected' : ''}
                style={{ background: swatch }}
                aria-label={`Use color ${swatch}`}
                aria-pressed={color === swatch}
                onClick={() => setColor(swatch)}
              />
            ))}
          </div>
          {error ? <p className="form-error">{error}</p> : null}
          <button className="enter" type="submit" disabled={!connected || name.trim().length < 2}>
            {connected ? 'Start chatting' : 'Connecting…'}
          </button>
        </form>
        <p className="hint">Open a second tab with another name to try a live conversation.</p>
      </section>
    </main>
  )
}

function ChatList({ you, chats, contacts, query, activePeerId, onQuery, onOpen, onNew, composing }) {
  const filteredChats = chats.filter((chat) => chat.peer.name.toLowerCase().includes(query.toLowerCase()))
  const filteredContacts = contacts.filter(
    (person) => person.id !== you.id && person.name.toLowerCase().includes(query.toLowerCase()),
  )

  return (
    <aside className="sidebar">
      <header className="side-head">
        <Avatar name={you.name} color={you.color} />
        <div>
          <strong>{you.name}</strong>
          <small>Chats</small>
        </div>
        <button type="button" className="ghost" onClick={onNew} aria-label="New chat">
          New chat
        </button>
      </header>
      <label className="search">
        <span className="sr-only">Search chats</span>
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Search or start a new chat"
        />
      </label>
      <div className="chat-scroll">
        {composing ? (
          <ul className="rows">
            {filteredContacts.map((person) => (
              <li key={person.id}>
                <button type="button" onClick={() => onOpen(person.id)}>
                  <Avatar name={person.name} color={person.color} />
                  <span>
                    <strong>{person.name}</strong>
                    <small>{person.online ? person.about || 'online' : 'offline'}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : filteredChats.length ? (
          <ul className="rows">
            {filteredChats.map((chat) => (
              <li key={chat.id}>
                <button
                  type="button"
                  className={chat.peer.id === activePeerId ? 'active' : ''}
                  onClick={() => onOpen(chat.peer.id)}
                >
                  <Avatar name={chat.peer.name} color={chat.peer.color} />
                  <span>
                    <strong>{chat.peer.name}</strong>
                    <small>
                      {chat.lastAuthorId === you.id ? 'You: ' : ''}
                      {chat.lastText}
                    </small>
                  </span>
                  <em>
                    <time>{formatListTime(chat.lastAt)}</time>
                    {chat.unread ? <b>{chat.unread}</b> : null}
                  </em>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-list">No chats yet. Start a new chat to message someone.</p>
        )}
      </div>
    </aside>
  )
}

function Composer({ disabled, onSend, onTyping }) {
  const [text, setText] = useState('')
  const timer = useRef(null)

  function bump(next) {
    onTyping(Boolean(next.trim()))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => onTyping(false), 1200)
  }

  function submit(event) {
    event.preventDefault()
    const value = text.trim()
    if (!value || disabled) return
    onSend(value)
    setText('')
    onTyping(false)
  }

  return (
    <form className="composer" onSubmit={submit}>
      <label className="sr-only" htmlFor="message">
        Message
      </label>
      <textarea
        id="message"
        rows={1}
        maxLength={2000}
        placeholder="Type a message"
        value={text}
        disabled={disabled}
        onChange={(event) => {
          setText(event.target.value)
          bump(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            submit(event)
          }
        }}
      />
      <button type="submit" disabled={disabled || !text.trim()} aria-label="Send message">
        Send
      </button>
    </form>
  )
}

function Thread({ chat }) {
  const scroller = useRef(null)
  const grouped = useMemo(() => {
    const items = []
    let lastDay = ''
    let lastAuthor = ''
    for (const message of chat.messages) {
      const day = formatDay(message.createdAt)
      if (day !== lastDay) {
        items.push({ type: 'day', id: `day-${message.id}`, label: day })
        lastDay = day
        lastAuthor = ''
      }
      items.push({
        type: 'message',
        ...message,
        stacked: message.authorId === lastAuthor,
      })
      lastAuthor = message.authorId
    }
    return items
  }, [chat.messages])

  useEffect(() => {
    const node = scroller.current
    if (node) node.scrollTop = node.scrollHeight
  }, [chat.messages, chat.typingLabel])

  if (!chat.peer) {
    return (
      <section className="thread empty-thread">
        <div>
          <h2>Chatterbox Live</h2>
          <p>Select a chat to start messaging. Each conversation stays between the two people in it.</p>
        </div>
      </section>
    )
  }

  return (
    <section className="thread">
      <header className="thread-head">
        <button type="button" className="back" onClick={chat.closeChat} aria-label="Back to chats">
          Back
        </button>
        <Avatar name={chat.peer.name} color={chat.peer.color} />
        <div>
          <strong>{chat.peer.name}</strong>
          <small>{chat.typingLabel || (chat.peer.online ? 'online' : 'offline')}</small>
        </div>
      </header>
      <div className="messages" ref={scroller}>
        {grouped.map((item) =>
          item.type === 'day' ? (
            <p className="day" key={item.id}>
              {item.label}
            </p>
          ) : (
            <article
              key={item.id}
              className={`bubble ${item.authorId === chat.you.id ? 'mine' : ''} ${item.stacked ? 'stacked' : ''}`}
            >
              <p>{item.text}</p>
              <footer>
                <time dateTime={new Date(item.createdAt).toISOString()}>{formatTime(item.createdAt)}</time>
                {item.authorId === chat.you.id ? <Ticks status={item.status} /> : null}
              </footer>
            </article>
          ),
        )}
        {chat.typingLabel ? <p className="typing-bubble">typing…</p> : null}
      </div>
      {chat.error ? (
        <button type="button" className="toast" onClick={chat.clearError}>
          {chat.error}
        </button>
      ) : null}
      <Composer disabled={!chat.connected} onSend={chat.send} onTyping={chat.setTypingState} />
    </section>
  )
}

function Messenger({ chat }) {
  const [query, setQuery] = useState('')
  const [composing, setComposing] = useState(false)

  function open(peerId) {
    setComposing(false)
    setQuery('')
    chat.openChat(peerId)
  }

  return (
    <div className={`app ${chat.peer ? 'chat-open' : ''}`}>
      <ChatList
        you={chat.you}
        chats={chat.chats}
        contacts={chat.contacts}
        query={query}
        onQuery={setQuery}
        activePeerId={chat.peer?.id}
        onOpen={open}
        onNew={() => setComposing((value) => !value)}
        composing={composing}
      />
      <Thread chat={chat} />
    </div>
  )
}

export default function App() {
  const chat = useChat()
  return (
    <>
      <Atmosphere />
      {chat.you ? (
        <Messenger chat={chat} />
      ) : (
        <Welcome
          palette={chat.palette}
          connected={chat.connected}
          error={chat.error}
          onJoin={chat.join}
        />
      )}
    </>
  )
}
