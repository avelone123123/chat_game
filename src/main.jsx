import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Инициализация SDK Яндекс.Игр (не мешает локальной разработке)
window.ysdk = null
if (window.YaGames) {
  window.YaGames.init()
    .then((sdk) => {
      window.ysdk = sdk
      sdk.features?.LoadingAPI?.ready?.()
      // имя игрока для чата (если авторизован)
      sdk.getPlayer?.({ scopes: false })
        .then((p) => { window._ysdkPlayer = p })
        .catch(() => { /* не авторизован — будет «Гость» */ })
    })
    .catch(() => { /* вне платформы Яндекса — работаем как обычно */ })
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
