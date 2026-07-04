// ==== Настройки онлайн-чата (Supabase Realtime) ====
//
// Чтобы включить РЕАЛЬНЫЙ чат между игроками:
//  1. Зайди на https://supabase.com → Sign in (можно через GitHub), это бесплатно.
//  2. Создай новый проект (New project). Придумай пароль БД — он для чата не нужен,
//     но Supabase его запросит.
//  3. Открой проект → слева Project Settings (шестерёнка) → Data API (или "API").
//  4. Скопируй оттуда:
//       - "Project URL"  →  вставь в SUPABASE_URL ниже
//       - ключ "anon public"  →  вставь в SUPABASE_ANON_KEY ниже
//  5. Сохрани файл. Всё — чат заработает у всех, кто откроет игру.
//
// Пока поля пустые, чат работает в ЛОКАЛЬНОМ режиме (сообщения видит только
// текущий игрок) — игра при этом не ломается.

export const SUPABASE_URL = 'https://irjwzwuvjaoprlrcknhq.supabase.co'
export const SUPABASE_ANON_KEY = 'sb_publishable_RtXydO6xi89wCdNIf-u8tQ_759vgazz'

// Название «комнаты». Все игроки с одинаковым значением видят общий чат.
export const CHAT_ROOM = 'city-global'

export const chatEnabled = () =>
  SUPABASE_URL.startsWith('http') && SUPABASE_ANON_KEY.length > 20
