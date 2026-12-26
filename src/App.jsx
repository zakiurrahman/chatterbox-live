import { useEffect, useMemo, useRef, useState } from 'react'
import { useChat } from './hooks/useChat.js'

function initials(name) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

function looksLikeEmail(value) {
  const email = value.trim()
  return email.length >= 6 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function personLabel(person) {
  return person.email || `@${person.username}`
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

function AuthGate({ palette, connected, booting, error, onLogin, onSignup, onClearError }) {
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [color, setColor] = useState(palette[0] ?? '#e2b56a')
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (palette.length && !palette.includes(color)) setColor(palette[0])
  }, [palette, color])

  const signingUp = mode === 'signup'
  const ready = connected && !booting
  const canSubmit = signingUp
    ? username.trim().length >= 3 && looksLikeEmail(email) && name.trim().length >= 2 && password.length >= 8 && confirm.length >= 8
    : username.trim().length >= 3 && password.length >= 8

  function submit(event) {
    event.preventDefault()
    setLocalError('')
    if (signingUp && password !== confirm) {
      setLocalError('Passwords do not match.')
      return
    }
    if (signingUp) onSignup({ username: username.trim(), email: email.trim(), name: name.trim(), password, color })
    else onLogin({ username: username.trim(), password })
  }

  return (
    <main className="join">
      <section className={`join-card ${signingUp ? 'signup' : ''}`}>
        <div className="join-copy">
          <p className="eyebrow">
            <span className={`live-dot ${ready ? 'on' : ''}`} />
            {ready ? 'Accounts are open' : 'Connecting'}
          </p>
          <h1>
            Chatterbox
            <em>Live</em>
          </h1>
          <p className="lede">
            {signingUp
              ? 'Create an account so people know they are talking to you.'
              : 'Log in to your account and pick up your private chats.'}
          </p>
        </div>
        <div className="auth-switch" role="tablist" aria-label="Account">
          <button type="button" role="tab" aria-selected={!signingUp} className={!signingUp ? 'selected' : ''} onClick={() => { setMode('login'); setLocalError(''); onClearError() }}>
            Log in
          </button>
          <button type="button" role="tab" aria-selected={signingUp} className={signingUp ? 'selected' : ''} onClick={() => { setMode('signup'); setLocalError(''); onClearError() }}>
            Sign up
          </button>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="username">{signingUp ? 'Username' : 'Username or email'}</label>
          <input
            id="username"
            autoComplete="username"
            maxLength={signingUp ? 20 : 254}
            placeholder={signingUp ? 'yourname' : 'yourname or email'}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
          {signingUp ? (
            <>
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <label htmlFor="display-name">Display name</label>
              <input
                id="display-name"
                autoComplete="nickname"
                maxLength={24}
                placeholder="What people will see"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </>
          ) : null}
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            placeholder="At least 8 characters"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {signingUp ? (
            <>
              <label htmlFor="confirm-password">Confirm password</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                placeholder="Repeat your password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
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
            </>
          ) : null}
          {localError || error ? <p className="form-error">{localError || error}</p> : null}
          <button className="enter" type="submit" disabled={!ready || !canSubmit}>
            {!ready ? 'Connecting…' : signingUp ? 'Create account' : 'Log in'}
          </button>
        </form>
        <p className="hint">
          {signingUp
            ? 'Use a unique email and username so people can find you.'
            : 'New here? Switch to Sign up and create your account.'}
        </p>
      </section>
    </main>
  )
}

function ChatList({ you, chats, contacts, query, activePeerId, onQuery, onOpen, onNew, onLogout, composing }) {
  const needle = query.toLowerCase()
  const filteredChats = chats.filter((chat) =>
    `${chat.peer.name} ${chat.peer.username} ${chat.peer.email || ''}`.toLowerCase().includes(needle),
  )
  const filteredContacts = contacts.filter(
    (person) => person.id !== you.id && `${person.name} ${person.username} ${person.email || ''}`.toLowerCase().includes(needle),
  )

  return (
    <aside className="sidebar">
      <header className="side-head">
        <Avatar name={you.name} color={you.color} />
        <div>
          <strong>{you.name}</strong>
          <small title={personLabel(you)}>{personLabel(you)}</small>
        </div>
        <div className="side-actions">
          <button type="button" className="ghost" onClick={onNew} aria-label="New chat">
            New chat
          </button>
          <button type="button" className="ghost" onClick={onLogout}>
            Log out
          </button>
        </div>
      </header>
      <label className="search">
        <span className="sr-only">Search chats</span>
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Search name, username, or email"
        />
      </label>
      <div className="chat-scroll">
        {composing ? (
          filteredContacts.length ? (
            <ul className="rows">
              {filteredContacts.map((person) => (
                <li key={person.id}>
                  <button type="button" onClick={() => onOpen(person.id)}>
                    <Avatar name={person.name} color={person.color} />
                    <span>
                      <strong>{person.name}</strong>
                      <small title={personLabel(person)}>
                        {personLabel(person)}
                        {person.online ? ' · online' : ' · offline'}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-list">{query ? 'No matching accounts.' : 'No other accounts yet. Ask someone to sign up, then start a chat.'}</p>
          )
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
          <p className="empty-list">{query ? 'No matching chats.' : 'No chats yet. Start a new chat to message a signed-in account.'}</p>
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
          <small title={personLabel(chat.peer)}>{chat.typingLabel || `${personLabel(chat.peer)} · ${chat.peer.online ? 'online' : 'offline'}`}</small>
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
        onLogout={chat.logout}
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
        <AuthGate
          palette={chat.palette}
          connected={chat.connected}
          booting={chat.booting}
          error={chat.error}
          onLogin={chat.login}
          onSignup={chat.signup}
          onClearError={chat.clearError}
        />
      )}
    </>
  )
}
