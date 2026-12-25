import { useEffect, useMemo, useRef, useState } from 'react'
import { loadProfile, useChat } from './hooks/useChat.js'

const REACTIONS = ['✦', '♡', '🔥', '👏', '😂']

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

function formatDay(stamp) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(stamp)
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

function JoinScreen({ palette, connected, error, onJoin }) {
  const saved = loadProfile()
  const [name, setName] = useState(saved?.name ?? '')
  const [color, setColor] = useState(saved?.color ?? palette[0] ?? '#e2b56a')

  useEffect(() => {
    if (!palette.length) return
    if (!palette.includes(color)) setColor(palette[0])
  }, [palette, color])

  function submit(event) {
    event.preventDefault()
    onJoin({ name: name.trim(), color, roomId: 'lobby' })
  }

  return (
    <main className="join">
      <section className="join-card">
        <div className="join-copy">
          <p className="eyebrow">
            <span className={`live-dot ${connected ? 'on' : ''}`} />
            {connected ? 'Rooms are open' : 'Connecting to the rooms'}
          </p>
          <h1>
            Chatterbox
            <em>Live</em>
          </h1>
          <p className="lede">
            A late-night room for conversations that feel present. Pick a name, choose a color, and step in.
          </p>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="display-name">What should the room call you?</label>
          <input
            id="display-name"
            name="name"
            autoComplete="nickname"
            maxLength={24}
            placeholder="Your name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <fieldset>
            <legend>Your color</legend>
            <div className="swatches">
              {(palette.length ? palette : ['#e2b56a']).map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  className={`swatch ${color === swatch ? 'selected' : ''}`}
                  style={{ '--swatch': swatch }}
                  aria-label={`Choose color ${swatch}`}
                  aria-pressed={color === swatch}
                  onClick={() => setColor(swatch)}
                />
              ))}
            </div>
          </fieldset>
          {error ? <p className="form-error">{error}</p> : null}
          <button className="enter" type="submit" disabled={!connected || name.trim().length < 2}>
            Enter the room
          </button>
        </form>
        <p className="hint">Open a second tab to watch messages travel live between people.</p>
      </section>
    </main>
  )
}

function RoomList({ rooms, room, unread, peopleCount, onSwitch, onClose }) {
  return (
    <nav className="rooms" aria-label="Chat rooms">
      <div className="panel-head">
        <p className="panel-kicker">Rooms</p>
        <button type="button" className="panel-close" onClick={onClose}>
          Close
        </button>
      </div>
      <ul>
        {rooms.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={item.id === room?.id ? 'active' : ''}
              onClick={() => onSwitch(item.id)}
            >
              <span className="room-mark" style={{ background: item.accent }} />
              <span>
                <strong>{item.name}</strong>
                <small>{item.topic}</small>
              </span>
              {unread[item.id] ? <b className="badge">{unread[item.id]}</b> : null}
            </button>
          </li>
        ))}
      </ul>
      <p className="panel-foot">{peopleCount} in this room</p>
    </nav>
  )
}

function PeoplePanel({ people, you, onClose }) {
  return (
    <aside className="people" aria-label="People in this room">
      <div className="panel-head">
        <p className="panel-kicker">In the room</p>
        <button type="button" className="panel-close" onClick={onClose}>
          Close
        </button>
      </div>
      <ul>
        {people.map((person) => (
          <li key={person.id}>
            <span className="avatar" style={{ background: person.color }}>
              {initials(person.name)}
            </span>
            <span>
              <strong>
                {person.name}
                {person.id === you?.id ? ' · you' : ''}
              </strong>
              <small>Here now</small>
            </span>
          </li>
        ))}
      </ul>
    </aside>
  )
}

function MessageBubble({ message, you, onReact }) {
  if (message.kind === 'system') {
    return (
      <p className="system" role="status">
        {message.text}
      </p>
    )
  }

  const mine = message.authorId === you?.id
  const reactionEntries = Object.entries(message.reactions ?? {})

  return (
    <article className={`bubble ${mine ? 'mine' : ''}`}>
      <span className="avatar" style={{ background: message.color }}>
        {initials(message.author)}
      </span>
      <div className="bubble-body">
        <header>
          <strong>{mine ? 'You' : message.author}</strong>
          <time dateTime={new Date(message.createdAt).toISOString()}>{formatTime(message.createdAt)}</time>
        </header>
        <p>{message.text}</p>
        <div className="reactions">
          {REACTIONS.map((emoji) => {
            const count = message.reactions?.[emoji]?.length ?? 0
            const active = message.reactions?.[emoji]?.includes(you?.id)
            return (
              <button
                key={emoji}
                type="button"
                className={active ? 'active' : ''}
                onClick={() => onReact(message.id, emoji)}
                aria-label={`React with ${emoji}`}
              >
                {emoji}
                {count ? <span>{count}</span> : null}
              </button>
            )
          })}
        </div>
        {reactionEntries.length ? (
          <p className="sr-only">
            {reactionEntries.map(([emoji, ids]) => `${emoji} ${ids.length}`).join(', ')}
          </p>
        ) : null}
      </div>
    </article>
  )
}

function Composer({ disabled, onSend, onTyping }) {
  const [text, setText] = useState('')
  const typingTimer = useRef(null)

  function bumpTyping(next) {
    onTyping(Boolean(next.trim()))
    clearTimeout(typingTimer.current)
    typingTimer.current = setTimeout(() => onTyping(false), 1400)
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
        maxLength={1000}
        placeholder="Write a message"
        value={text}
        disabled={disabled}
        onChange={(event) => {
          setText(event.target.value)
          bumpTyping(event.target.value)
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

function ChatApp({ chat }) {
  const scroller = useRef(null)
  const [roomsOpen, setRoomsOpen] = useState(false)
  const [peopleOpen, setPeopleOpen] = useState(false)
  const grouped = useMemo(() => {
    const items = []
    let lastDay = ''
    for (const message of chat.messages) {
      const day = formatDay(message.createdAt)
      if (day !== lastDay) {
        items.push({ type: 'day', id: `day-${day}-${message.id}`, label: day })
        lastDay = day
      }
      items.push({ type: 'message', ...message })
    }
    return items
  }, [chat.messages])

  useEffect(() => {
    const node = scroller.current
    if (node) node.scrollTop = node.scrollHeight
  }, [chat.messages, chat.typingLabel])

  useEffect(() => {
    setRoomsOpen(false)
    setPeopleOpen(false)
  }, [chat.room?.id])

  return (
    <div className={`shell ${roomsOpen ? 'rooms-open' : ''} ${peopleOpen ? 'people-open' : ''}`}>
      <header className="topbar">
        <button type="button" className="icon-btn rooms-toggle" onClick={() => setRoomsOpen((open) => !open)}>
          Rooms
        </button>
        <div className="brand-lockup">
          <p>Chatterbox Live</p>
          <h2>{chat.room?.name}</h2>
          <span>{chat.room?.topic}</span>
        </div>
        <div className="top-meta">
          <span className={`live-pill ${chat.connected ? 'on' : ''}`}>
            <i />
            {chat.connected ? 'Live' : 'Offline'}
          </span>
          <button type="button" className="icon-btn people-toggle" onClick={() => setPeopleOpen((open) => !open)}>
            {chat.people.length} here
          </button>
        </div>
      </header>

      {(roomsOpen || peopleOpen) && (
        <button
          type="button"
          className="scrim"
          aria-label="Close side panels"
          onClick={() => {
            setRoomsOpen(false)
            setPeopleOpen(false)
          }}
        />
      )}

      <div className="stage">
        <RoomList
          rooms={chat.rooms}
          room={chat.room}
          unread={chat.unread}
          peopleCount={chat.people.length}
          onSwitch={chat.switchRoom}
          onClose={() => setRoomsOpen(false)}
        />

        <section className="conversation">
          <div className="thread" ref={scroller}>
            {grouped.map((item) =>
              item.type === 'day' ? (
                <p className="day" key={item.id}>
                  {item.label}
                </p>
              ) : (
                <MessageBubble key={item.id} message={item} you={chat.you} onReact={chat.react} />
              ),
            )}
            {chat.typingLabel ? <p className="typing">{chat.typingLabel}</p> : null}
          </div>
          {chat.error ? (
            <button type="button" className="toast" onClick={chat.clearError}>
              {chat.error}
            </button>
          ) : null}
          <Composer disabled={!chat.connected} onSend={chat.send} onTyping={chat.setTypingState} />
        </section>

        <PeoplePanel people={chat.people} you={chat.you} onClose={() => setPeopleOpen(false)} />
      </div>
    </div>
  )
}

export default function App() {
  const chat = useChat()
  const joined = Boolean(chat.you)

  return (
    <>
      <Atmosphere />
      {joined ? (
        <ChatApp chat={chat} />
      ) : (
        <JoinScreen
          palette={chat.palette}
          connected={chat.connected}
          error={chat.error}
          onJoin={chat.join}
        />
      )}
    </>
  )
}
