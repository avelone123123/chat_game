import { useEffect, useRef, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_ANON_KEY, CHAT_ROOM, chatEnabled } from './chatConfig.js'
import { loadName } from './settings.js'

// Имя игрока: приоритет — заданный в меню ник, иначе имя из SDK Яндекса.
function resolveName() {
  try {
    const saved = localStorage.getItem('chatName')
    if (saved) return saved
  } catch { /* игнор */ }
  try {
    const p = window._ysdkPlayer
    if (p?.getName && p.getName()) return p.getName()
  } catch { /* игнор */ }
  return loadName()
}

let channel = null
let supa = null

export default function Chat() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [online, setOnline] = useState(chatEnabled())
  const [unread, setUnread] = useState(0)
  const nameRef = useRef(resolveName())
  const listRef = useRef(null)

  // Подключение к каналу Realtime
  useEffect(() => {
    if (!chatEnabled()) { setOnline(false); return }
    supa = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      realtime: { params: { eventsPerSecond: 5 } },
    })
    channel = supa.channel('room:' + CHAT_ROOM, { config: { broadcast: { self: true } } })
    channel
      .on('broadcast', { event: 'msg' }, (payload) => {
        const m = payload.payload
        setMessages((prev) => [...prev.slice(-80), m])
      })
      .subscribe((status) => {
        setOnline(status === 'SUBSCRIBED')
      })
    return () => {
      try { channel?.unsubscribe() } catch { /* игнор */ }
      channel = null; supa = null
    }
  }, [])

  // Автопрокрутка вниз + счётчик непрочитанных
  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
    if (!open && messages.length) setUnread((u) => u + 1)
  }, [messages, open])

  useEffect(() => { if (open) setUnread(0) }, [open])

  const send = () => {
    const body = text.trim().slice(0, 200)
    if (!body) return
    const m = { name: nameRef.current, body, ts: Date.now(), id: Math.random().toString(36).slice(2) }
    if (channel && online) {
      channel.send({ type: 'broadcast', event: 'msg', payload: m })
    } else {
      // локальный режим — показываем только себе
      setMessages((prev) => [...prev.slice(-80), m])
    }
    setText('')
  }

  const onKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); send() }
    e.stopPropagation() // чтобы игра не ловила WASD во время набора
  }

  if (!open) {
    return (
      <button className="chat-toggle" onClick={() => setOpen(true)}>
        💬{unread > 0 && <span className="chat-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
    )
  }

  return (
    <div className="chat-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="chat-head">
        <span className={'chat-dot ' + (online ? 'on' : 'off')} />
        <span className="chat-title">Чат {online ? 'онлайн' : '(локально)'}</span>
        <button className="chat-close" onClick={() => setOpen(false)}>✕</button>
      </div>
      <div className="chat-list" ref={listRef}>
        {messages.length === 0 && (
          <div className="chat-empty">
            {online ? 'Напиши первым 👋' : 'Онлайн-чат не настроен — сообщения видишь только ты. См. src/chatConfig.js'}
          </div>
        )}
        {messages.map((m) => (
          <div className="chat-msg" key={m.id}>
            <b className={m.name === nameRef.current ? 'me' : ''}>{m.name}:</b> {m.body}
          </div>
        ))}
      </div>
      <div className="chat-input">
        <input
          value={text}
          maxLength={200}
          placeholder="Сообщение…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
        />
        <button onClick={send}>➤</button>
      </div>
    </div>
  )
}
