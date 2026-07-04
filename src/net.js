import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_ANON_KEY, CHAT_ROOM, chatEnabled } from './chatConfig.js'

// Синхронизация игроков по карте через Supabase Realtime.
// onUpsert(id, data) — появился/обновился игрок; onLeave(id) — вышел.
export function startNet({ name, skin, onUpsert, onLeave }) {
  if (!chatEnabled()) return null

  const selfId = 'p_' + Math.random().toString(36).slice(2, 10)
  const supa = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    realtime: { params: { eventsPerSecond: 20 } },
  })
  const channel = supa.channel('pose:' + CHAT_ROOM, {
    config: { broadcast: { self: false }, presence: { key: selfId } },
  })

  channel.on('broadcast', { event: 'pose' }, ({ payload }) => {
    if (payload.id === selfId) return
    onUpsert(payload.id, payload)
  })

  // Уход игрока — через Presence
  channel.on('presence', { event: 'leave' }, ({ leftPresences }) => {
    for (const p of leftPresences) if (p.id && p.id !== selfId) onLeave(p.id)
  })

  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      channel.track({ id: selfId, name, skin })
    }
  })

  let lastSent = 0
  const sendPose = (pose) => {
    // троттлинг ~15 раз/сек
    const now = performance.now()
    if (now - lastSent < 66) return
    lastSent = now
    channel.send({
      type: 'broadcast', event: 'pose',
      payload: { id: selfId, name, skin, ...pose },
    })
  }

  const stop = () => {
    try { channel.untrack() } catch { /* игнор */ }
    try { channel.unsubscribe() } catch { /* игнор */ }
  }

  return { selfId, sendPose, stop }
}
