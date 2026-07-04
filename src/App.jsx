import { useState } from 'react'
import Game from './Game'
import { SKINS } from './characters.js'
import { loadName, saveName, loadSens, saveSens, loadSkin, saveSkin } from './settings.js'
import './App.css'

export default function App() {
  const [screen, setScreen] = useState('menu')
  const [name, setName] = useState(loadName())
  const [sens, setSens] = useState(loadSens())
  const [skin, setSkin] = useState(loadSkin())
  const [showSettings, setShowSettings] = useState(false)

  const enter = () => {
    saveName(name)
    saveSens(sens)
    saveSkin(skin)
    setScreen('game')
  }

  if (screen === 'game') {
    return <Game onExit={() => setScreen('menu')} />
  }

  return (
    <div className="menu-wrap">
      <Game spectator />

      <div className="menu-ui">
        <h1 className="menu-title">Город: приключения</h1>

        <div className="menu-field">
          <label>Ник в игре</label>
          <input
            className="menu-input"
            value={name}
            maxLength={20}
            placeholder="Введите ник"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setName(saveName(name))}
          />
        </div>

        <div className="menu-field">
          <label>Скин персонажа</label>
          <div className="skin-row">
            {SKINS.map((s) => (
              <button
                key={s.id}
                className={'skin-chip' + (skin === s.id ? ' active' : '')}
                style={{ '--skin-color': s.color }}
                onClick={() => { setSkin(s.id); saveSkin(s.id) }}
              >
                <span className="skin-dot" />
                {s.name}
              </button>
            ))}
          </div>
        </div>

        <div className="menu-buttons">
          <button className="enter-btn" onClick={enter}>Войти в игру</button>
          <button className="settings-btn" onClick={() => setShowSettings(true)}>⚙ Настройки</button>
        </div>
      </div>

      {showSettings && (
        <div className="modal-backdrop" onClick={() => { saveSens(sens); setShowSettings(false) }}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Настройки</h2>

            <div className="setting-row">
              <div className="setting-label">
                <span>Чувствительность камеры</span>
                <b>{sens.toFixed(2)}×</b>
              </div>
              <input
                type="range"
                min="0.3" max="2.5" step="0.05"
                value={sens}
                onChange={(e) => { const v = parseFloat(e.target.value); setSens(v); saveSens(v) }}
              />
              <div className="setting-hint">Меньше — плавнее, больше — резче поворот</div>
            </div>

            <button className="modal-close-btn" onClick={() => { saveSens(sens); setShowSettings(false) }}>
              Готово
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
