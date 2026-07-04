import { useRef } from 'react'

// Виртуальный джойстик слева + кнопки действий справа.
// Пишет вектор движения в touchRef.current.{mx,my,active}.
export default function TouchControls({ touchRef, inCar, onAction, onJump, onKick }) {
  const baseRef = useRef(null)
  const knobRef = useRef(null)
  const stateRef = useRef({ id: null, cx: 0, cy: 0, R: 55 })

  const start = (e) => {
    const base = baseRef.current
    const rect = base.getBoundingClientRect()
    const st = stateRef.current
    st.id = e.pointerId
    st.cx = rect.left + rect.width / 2
    st.cy = rect.top + rect.height / 2
    st.R = rect.width / 2
    base.setPointerCapture(e.pointerId)
    move(e)
  }
  const move = (e) => {
    const st = stateRef.current
    if (st.id !== e.pointerId) return
    let dx = e.clientX - st.cx
    let dy = e.clientY - st.cy
    const len = Math.hypot(dx, dy)
    const max = st.R
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max }
    touchRef.current.mx = dx / max
    touchRef.current.my = dy / max
    touchRef.current.active = true
    if (knobRef.current) knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`
  }
  const end = (e) => {
    const st = stateRef.current
    if (st.id !== e.pointerId) return
    st.id = null
    touchRef.current.mx = 0
    touchRef.current.my = 0
    touchRef.current.active = false
    if (knobRef.current) knobRef.current.style.transform = 'translate(0,0)'
  }

  return (
    <div className="touch-ui">
      <div
        className="joystick"
        ref={baseRef}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <div className="joystick-knob" ref={knobRef} />
      </div>

      <div className="touch-buttons">
        {inCar ? (
          <button className="tbtn tbtn-blue" onPointerDown={onAction}>Старт<br />гонки</button>
        ) : (
          <>
            <button className="tbtn tbtn-kick" onPointerDown={onKick}>Удар</button>
            <button className="tbtn tbtn-jump" onPointerDown={onJump}>Прыжок</button>
          </>
        )}
        <button className="tbtn tbtn-car" onPointerDown={onAction}>
          {inCar ? 'Выйти' : 'В машину'}
        </button>
      </div>
    </div>
  )
}
