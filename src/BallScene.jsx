import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import './App.css'

// Физика
const GRAVITY = 0.6        // сила тяжести (px/кадр^2)
const RESTITUTION = 0.72   // упругость отскока (0..1)
const FRICTION = 0.99      // сопротивление воздуха
const FLOOR_FRICTION = 0.92 // трение о пол при качении
const BALL_SIZE = 150      // диаметр мяча в px

export default function BallScene() {
  const fieldRef = useRef(null)
  const canvasRef = useRef(null)

  const ball = useRef({
    x: 280,
    y: 160,
    vx: 0,
    vy: 0,
    r: BALL_SIZE / 2,
    angle: 0, // накопленный угол качения (рад)
  })

  const drag = useRef({
    active: false,
    points: [],
    offsetX: 0,
    offsetY: 0,
  })

  const [grabbing, setGrabbing] = useState(false)

  useEffect(() => {
    const field = fieldRef.current
    const canvas = canvasRef.current

    // ---- Three.js сцена ----
    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera()
    camera.position.z = 600

    // Текстура металла, обёрнутая вокруг сферы
    const texture = new THREE.TextureLoader().load('/ball.jpg')
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapS = THREE.RepeatWrapping
    texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(3, 2)
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy()

    const geometry = new THREE.SphereGeometry(ball.current.r, 96, 96)
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      metalness: 0.1,   // высокая металличность без envMap делает шар чёрным
      roughness: 0.65,
    })
    const sphere = new THREE.Mesh(geometry, material)
    scene.add(sphere)

    // Свет — даёт объём, чтобы шар читался круглым
    scene.add(new THREE.AmbientLight(0xffffff, 1.6))
    const key = new THREE.DirectionalLight(0xffffff, 1.8)
    key.position.set(-0.6, 0.9, 0.8)
    scene.add(key)
    const rim = new THREE.DirectionalLight(0xffffff, 0.8)
    rim.position.set(0.7, -0.4, 0.5)
    scene.add(rim)

    const resize = () => {
      const W = field.clientWidth
      const H = field.clientHeight
      renderer.setSize(W, H, false)
      // ортокамера: 1 мир. ед. = 1 px, начало координат в центре
      camera.left = -W / 2
      camera.right = W / 2
      camera.top = H / 2
      camera.bottom = -H / 2
      camera.near = -1000
      camera.far = 1000
      camera.updateProjectionMatrix()
    }
    resize()
    window.addEventListener('resize', resize)

    let raf
    const tick = () => {
      const b = ball.current
      const W = field.clientWidth
      const H = field.clientHeight

      if (!drag.current.active) {
        b.vy += GRAVITY
        b.vx *= FRICTION
        b.vy *= FRICTION
        b.x += b.vx
        b.y += b.vy

        if (b.x - b.r < 0) { b.x = b.r; b.vx = -b.vx * RESTITUTION }
        if (b.x + b.r > W) { b.x = W - b.r; b.vx = -b.vx * RESTITUTION }
        if (b.y - b.r < 0) { b.y = b.r; b.vy = -b.vy * RESTITUTION }
        if (b.y + b.r > H) {
          b.y = H - b.r
          b.vy = -b.vy * RESTITUTION
          b.vx *= FLOOR_FRICTION
          if (Math.abs(b.vy) < 1.2) b.vy = 0
        }
      }

      // качение: угол = пройденный путь / радиус
      b.angle -= b.vx / b.r

      // px (начало слева-сверху) -> мировые координаты (центр, ось Y вверх)
      sphere.position.x = b.x - W / 2
      sphere.position.y = H / 2 - b.y
      sphere.rotation.z = b.angle

      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      geometry.dispose()
      material.dispose()
      texture.dispose()
      renderer.dispose()
    }
  }, [])

  // ===== Перетаскивание / бросок =====
  const toLocal = (e) => {
    const bounds = fieldRef.current.getBoundingClientRect()
    return { x: e.clientX - bounds.left, y: e.clientY - bounds.top }
  }

  const onPointerDown = (e) => {
    const b = ball.current
    const { x: px, y: py } = toLocal(e)
    // хватаем только если попали по мячу
    if (Math.hypot(px - b.x, py - b.y) > b.r) return

    drag.current.active = true
    drag.current.offsetX = px - b.x
    drag.current.offsetY = py - b.y
    drag.current.points = [{ x: px, y: py, t: performance.now() }]
    b.vx = 0
    b.vy = 0
    setGrabbing(true)
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const onPointerMove = (e) => {
    if (!drag.current.active) return
    const b = ball.current
    const { x: px, y: py } = toLocal(e)
    b.x = px - drag.current.offsetX
    b.y = py - drag.current.offsetY
    drag.current.points.push({ x: px, y: py, t: performance.now() })
    if (drag.current.points.length > 6) drag.current.points.shift()
  }

  const onPointerUp = (e) => {
    if (!drag.current.active) return
    drag.current.active = false
    setGrabbing(false)

    const b = ball.current
    const pts = drag.current.points
    if (pts.length >= 2) {
      const a = pts[0]
      const z = pts.at(-1)
      const dt = Math.max(z.t - a.t, 16) / 16
      b.vx = ((z.x - a.x) / dt) * 1.1
      b.vy = ((z.y - a.y) / dt) * 1.1
      const max = 60
      b.vx = Math.max(-max, Math.min(max, b.vx))
      b.vy = Math.max(-max, Math.min(max, b.vy))
    }
    e.currentTarget.releasePointerCapture?.(e.pointerId)
  }

  return (
    <div className="field" ref={fieldRef}>
      <canvas
        ref={canvasRef}
        className={`scene ${grabbing ? 'grab' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
    </div>
  )
}
