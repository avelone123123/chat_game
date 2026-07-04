// Общие пользовательские настройки (никнейм, чувствительность камеры).
// Хранятся в localStorage, чтобы меню, игра и чат читали одно и то же.

const NAME_KEY = 'chatName'
const SENS_KEY = 'camSens'
const SKIN_KEY = 'skinId'

export function loadName() {
  try {
    const n = localStorage.getItem(NAME_KEY)
    if (n) return n
  } catch { /* игнор */ }
  const n = 'Гость' + (100 + Math.floor(Math.random() * 900))
  saveName(n)
  return n
}

export function saveName(name) {
  const clean = String(name).trim().slice(0, 20) || ('Гость' + (100 + Math.floor(Math.random() * 900)))
  try { localStorage.setItem(NAME_KEY, clean) } catch { /* игнор */ }
  return clean
}

// Чувствительность камеры: множитель 0.3..2.5, по умолчанию 1.0
export function loadSens() {
  try {
    const v = parseFloat(localStorage.getItem(SENS_KEY))
    if (!isNaN(v)) return Math.min(2.5, Math.max(0.3, v))
  } catch { /* игнор */ }
  return 1.0
}

export function saveSens(v) {
  const clamped = Math.min(2.5, Math.max(0.3, Number(v) || 1))
  try { localStorage.setItem(SENS_KEY, String(clamped)) } catch { /* игнор */ }
  return clamped
}

// Выбранный скин персонажа
export function loadSkin() {
  try { return localStorage.getItem(SKIN_KEY) || 'classic' } catch { return 'classic' }
}
export function saveSkin(id) {
  try { localStorage.setItem(SKIN_KEY, id) } catch { /* игнор */ }
  return id
}
