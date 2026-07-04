import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { CITY_MODELS, buildCity, cellToWorld, TILE, GN } from './world.js'
import { preloadSkin, makeCharacter, makeNameTag } from './characters.js'
import { startNet } from './net.js'
import TouchControls from './TouchControls.jsx'
import Chat from './Chat.jsx'
import { loadSens, loadSkin, loadName } from './settings.js'

const WALK_SPEED = 3.0
const RUN_SPEED = 7.0
const TURN_LERP = 0.2
const GRAVITY = -22
const JUMP_SPEED = 8
const BALL_R = 0.35

const isTouchDevice =
  typeof window !== 'undefined' &&
  ('ontouchstart' in window || navigator.maxTouchPoints > 0)

export default function Game({ onExit, spectator = false }) {
  const mountRef = useRef(null)
  const touchRef = useRef({ mx: 0, my: 0, active: false, jump: false, kick: false, action: false })
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState(null)
  const [hud, setHud] = useState({
    coins: 0, total: 0, goals: 0, inCar: false,
    lap: null, best: null, cp: 0, cpTotal: 0, objective: '',
  })
  const hudPush = useRef(setHud)
  hudPush.current = setHud

  useEffect(() => {
    const mount = mountRef.current
    let raf
    let disposed = false

    // ---------- Рендер ----------
    const renderer = new THREE.WebGLRenderer({ antialias: !isTouchDevice, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouchDevice ? 1.5 : 2))
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x9fc6f0)
    scene.fog = new THREE.Fog(0x9fc6f0, 90, 240)

    const camera = new THREE.PerspectiveCamera(58, mount.clientWidth / mount.clientHeight, 0.1, 600)

    // ---------- Свет ----------
    scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x55603a, 1.15))
    const sun = new THREE.DirectionalLight(0xfff2d6, 1.7)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 120
    const S = 45
    sun.shadow.camera.left = -S; sun.shadow.camera.right = S
    sun.shadow.camera.top = S; sun.shadow.camera.bottom = -S
    sun.shadow.bias = -0.0004
    scene.add(sun)
    scene.add(sun.target)

    // ---------- Земля (общий газон под городом) ----------
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x6ba53f, roughness: 1 })
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(GN * TILE + 40, GN * TILE + 40), groundMat)
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.02
    ground.receiveShadow = true
    scene.add(ground)

    // ---------- Игрок / состояние ----------
    const player = { pos: new THREE.Vector3(0, 0, 0), yaw: 0 }
    const phys = { vy: 0, grounded: true }
    const colliders = []       // {x,z,r,box?,hw?}
    const coins = []           // {mesh, x, z, taken}
    const flags = []           // {mesh, x, z}
    let football = null
    let coinsTaken = 0
    let goalsScored = 0

    // Гонка
    const race = { active: false, cp: 0, t: 0, best: loadBest(), lastLap: null }

    // Машина
    let inCar = false
    const car = {
      group: null, modelYaw: 0,
      pos: new THREE.Vector3(TILE, 0, 0),
      heading: Math.PI / 2, speed: 0, radius: 2.4, halfW: 1.1,
    }

    // Камера
    let camYaw = Math.PI
    let camPitch = 0.42
    const camDist = 5.5
    // Чувствительность камеры (множитель), берётся из настроек
    let sensMul = loadSens()
    const onStorage = () => { sensMul = loadSens() }
    window.addEventListener('storage', onStorage)

    // Спектатор-ИИ (гуляет в меню)
    const ai = { mode: 'idle', timer: 1.5, target: new THREE.Vector3(), run: false }

    // ---------- Ввод ----------
    const keys = {}
    const dom = renderer.domElement

    const tryEnterExitCar = () => {
      if (!car.group) return
      if (!inCar) {
        if (player.pos.distanceTo(car.pos) < 5) {
          inCar = true; car.speed = 0
          if (char) char.root.visible = false
        }
      } else {
        inCar = false
        race.active = false
        highlightFlag(-1)
        if (char) char.root.visible = true
        const rightV = new THREE.Vector3(Math.cos(car.heading), 0, -Math.sin(car.heading))
        player.pos.copy(car.pos).addScaledVector(rightV, car.halfW + 1.2)
        player.pos.y = 0; phys.vy = 0; phys.grounded = true
      }
      pushHud()
    }
    const doJump = () => {
      if (phys.grounded && !inCar) {
        phys.vy = JUMP_SPEED; phys.grounded = false
        char?.play('jump', true)
      }
    }
    const doKick = () => {
      if (inCar || kick.playing > 0) return
      char?.play('kick', true)
      kick.playing = 0.9; kick.t = 0.32; kick.armed = true
    }

    const typing = () => {
      const el = document.activeElement
      return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')
    }
    const onKeyDown = (e) => {
      if (typing()) return // набираем в чате — игра не реагирует
      keys[e.code] = true
      if (e.code === 'Escape') onExit?.()
      if (e.code === 'Space') { e.preventDefault(); doJump() }
      if (e.code === 'KeyF') tryEnterExitCar()
      if (e.code === 'KeyR' && inCar) startRace()
    }
    const onKeyUp = (e) => { keys[e.code] = false }
    // ПК: зажать ПКМ и двигать мышью — поворот камеры; ЛКМ — удар по мячу
    let dragging = false
    const onMouseMove = (e) => {
      if (!dragging) return
      camYaw -= e.movementX * 0.0035 * sensMul
      camPitch = Math.max(0.1, Math.min(1.15, camPitch + e.movementY * 0.0035 * sensMul))
    }
    const onMouseDown = (e) => {
      if (e.button === 2) { dragging = true; e.preventDefault() }
      else if (e.button === 0) doKick()
    }
    const onMouseUp = (e) => { if (e.button === 2) dragging = false }
    const onContext = (e) => e.preventDefault()

    if (!spectator) {
      window.addEventListener('keydown', onKeyDown)
      window.addEventListener('keyup', onKeyUp)
      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp)
      dom.addEventListener('mousedown', onMouseDown)
      dom.addEventListener('contextmenu', onContext)
    }

    // Телефон: провести пальцем по экрану — поворот камеры.
    // Игнорируем зоны джойстика (левый низ) и кнопок (правый низ) — там свои обработчики.
    let lookId = null, lookLastX = 0, lookLastY = 0
    const inUIZone = (x, y) => {
      const W = window.innerWidth, H = window.innerHeight
      const bottom = y > H - 180
      const leftJoy = x < 190 && bottom     // джойстик
      const rightBtn = x > W - 190 && bottom // кнопки действий
      return leftJoy || rightBtn
    }
    const onTouchStart = (e) => {
      for (const t of e.changedTouches) {
        if (lookId === null && !inUIZone(t.clientX, t.clientY)) {
          lookId = t.identifier; lookLastX = t.clientX; lookLastY = t.clientY
        }
      }
    }
    const onTouchMove = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === lookId) {
          camYaw -= (t.clientX - lookLastX) * 0.005 * sensMul
          camPitch = Math.max(0.1, Math.min(1.15, camPitch + (t.clientY - lookLastY) * 0.005 * sensMul))
          lookLastX = t.clientX; lookLastY = t.clientY
        }
      }
    }
    const onTouchEnd = (e) => {
      for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null
    }
    if (!spectator && isTouchDevice) {
      dom.addEventListener('touchstart', onTouchStart, { passive: true })
      dom.addEventListener('touchmove', onTouchMove, { passive: true })
      dom.addEventListener('touchend', onTouchEnd, { passive: true })
    }

    // ---------- Персонаж (скин) ----------
    const localSkinId = loadSkin()
    const playerName = loadName()
    let char = null // контроллер локального персонажа
    const kick = { armed: false, t: 0, playing: 0 }

    // ---------- Мультиплеер ----------
    let net = null
    const remotes = new Map() // id -> { ctrl, tag, target, yaw, state, skin, name, lastSeen, loading }

    const removeRemote = (id) => {
      const rp = remotes.get(id)
      if (!rp) return
      rp.ctrl?.dispose()
      if (rp.tag) scene.remove(rp.tag)
      remotes.delete(id)
    }

    function onNetUpsert(id, data) {
      let rp = remotes.get(id)
      if (!rp) {
        rp = {
          ctrl: null, tag: null, loading: true,
          target: new THREE.Vector3(data.x, 0, data.z),
          yaw: data.yaw || 0, state: data.state || 'idle',
          skin: data.skin, name: data.name, lastSeen: performance.now(),
        }
        remotes.set(id, rp)
        preloadSkin(data.skin).then(() => {
          if (disposed || !remotes.has(id)) return
          const ctrl = makeCharacter(data.skin)
          ctrl.root.position.set(rp.target.x, 0, rp.target.z)
          scene.add(ctrl.root)
          const tag = makeNameTag(rp.name)
          scene.add(tag)
          rp.ctrl = ctrl; rp.tag = tag; rp.loading = false
        }).catch(() => {})
      } else {
        rp.target.set(data.x, 0, data.z)
        rp.yaw = data.yaw || 0
        rp.state = data.state || 'idle'
        rp.lastSeen = performance.now()
        if (data.name !== rp.name && rp.tag) {
          scene.remove(rp.tag); rp.tag = makeNameTag(data.name); scene.add(rp.tag); rp.name = data.name
        }
        if (data.skin !== rp.skin && !rp.loading) {
          rp.skin = data.skin; rp.loading = true
          rp.ctrl?.dispose(); rp.ctrl = null
          preloadSkin(data.skin).then(() => {
            if (disposed || !remotes.has(id)) return
            const ctrl = makeCharacter(data.skin)
            ctrl.root.position.copy(rp.target)
            scene.add(ctrl.root)
            rp.ctrl = ctrl; rp.loading = false
          }).catch(() => {})
        }
      }
    }
    function onNetLeave(id) { removeRemote(id) }

    // ---------- Загрузка ассетов ----------
    const gltfLoader = new GLTFLoader()
    const loadGLTF = (url) => new Promise((res, rej) =>
      gltfLoader.load(url, (g) => res(g), undefined, rej))

    const modelProtos = {}
    const get = (key) => {
      const proto = modelProtos[key]
      const clone = proto.clone(true)
      clone.traverse((o) => {
        if (o.isMesh && o.material) o.material = o.material // общий материал ок для статики
      })
      return clone
    }

    async function boot() {
      try {
        // Считаем прогресс по числу ассетов
        const cityEntries = Object.entries(CITY_MODELS)
        const total = cityEntries.length + 2 /* скин + машина */
        let done = 0
        const bump = () => { done++; if (!disposed) setProgress(Math.round((done / total) * 100)) }

        // Город
        for (const [key, url] of cityEntries) {
          const g = await loadGLTF(url)
          const root = g.scene
          root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
          modelProtos[key] = root
          bump()
          if (disposed) return
        }

        const info = buildCity({ scene, get, colliders })
        football = info.football

        // Монеты (по дорогам, не на перекрёстках)
        const coinProto = modelProtos.coin
        const roadSpots = info.roadCells.filter((rc) => !rc.inter)
        shuffle(roadSpots)
        const coinCount = Math.min(20, roadSpots.length)
        for (let i = 0; i < coinCount; i++) {
          const spot = roadSpots[i]
          const m = coinProto.clone(true)
          m.scale.setScalar(3.2)
          m.position.set(spot.x, 1.1, spot.z)
          m.traverse((o) => { if (o.isMesh) o.castShadow = true })
          scene.add(m)
          coins.push({ mesh: m, x: spot.x, z: spot.z, taken: false })
        }

        // Флаги гонки — по кольцу вокруг города
        const flagCells = [
          [0, 0], [0, 6], [0, 12], [6, 12],
          [12, 12], [12, 6], [12, 0], [6, 0],
        ]
        const flagProto = modelProtos.flag
        for (const [r, c] of flagCells) {
          const { x, z } = cellToWorld(r, c)
          const m = flagProto.clone(true)
          m.scale.setScalar(4)
          m.position.set(x, 0, z)
          m.traverse((o) => {
            if (o.isMesh) {
              o.castShadow = true
              if (o.material) o.material = o.material.clone() // свой материал для подсветки
            }
          })
          scene.add(m)
          flags.push({ mesh: m, x, z })
        }

        // Мяч
        const ballTex = new THREE.TextureLoader().load('/soccer.png')
        ballTex.colorSpace = THREE.SRGBColorSpace
        soccer = new THREE.Mesh(
          new THREE.SphereGeometry(BALL_R, 40, 40),
          new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.75 })
        )
        soccer.castShadow = true
        ballHome.set(football ? football.cx : 0, BALL_R, football ? football.cz : 0)
        soccer.position.copy(ballHome)
        scene.add(soccer)

        // Персонаж выбранного скина
        await preloadSkin(localSkinId); bump()
        if (disposed) return
        char = makeCharacter(localSkinId)
        char.root.position.copy(player.pos)
        scene.add(char.root)

        // Машина
        const carGltf = await loadGLTF('/car.glb'); bump()
        if (disposed) return
        const m = carGltf.scene
        const size0 = new THREE.Vector3()
        new THREE.Box3().setFromObject(m).getSize(size0)
        m.scale.setScalar(4.6 / Math.max(size0.x, size0.z))
        const box1 = new THREE.Box3().setFromObject(m)
        const ctr = new THREE.Vector3(); box1.getCenter(ctr)
        m.position.x -= ctr.x; m.position.z -= ctr.z; m.position.y -= box1.min.y
        m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
        const size1 = new THREE.Vector3(); box1.getSize(size1)
        car.modelYaw = size1.x > size1.z ? Math.PI / 2 : 0
        car.radius = Math.max(size1.x, size1.z) / 2 * 0.9
        car.halfW = Math.min(size1.x, size1.z) / 2
        car.group = new THREE.Group()
        car.group.add(m)
        car.group.position.copy(car.pos)
        car.group.rotation.y = car.heading + car.modelYaw
        scene.add(car.group)

        // Запуск сетевой синхронизации (кроме заставки-меню)
        if (!spectator && !disposed) {
          net = startNet({
            name: playerName, skin: localSkinId,
            onUpsert: onNetUpsert, onLeave: onNetLeave,
          })
        }

        if (!disposed) { setLoading(false); pushHud() }
      } catch (e) {
        if (!disposed) setError(e?.message || 'ошибка загрузки')
      }
    }

    let soccer = null
    const ballVel = new THREE.Vector3()
    const ballHome = new THREE.Vector3()
    const rollAxis = new THREE.Vector3()

    boot()

    // ---------- Гонка ----------
    function startRace() {
      race.active = true; race.cp = 0; race.t = 0
      highlightFlag(0)
    }
    function highlightFlag(idx) {
      flags.forEach((f, i) => {
        f.mesh.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material.emissive?.setHex(i === idx ? 0x2266ff : 0x000000)
          }
        })
      })
    }

    // ---------- HUD ----------
    let lastHudStr = ''
    function pushHud() {
      let objective
      if (inCar) {
        objective = race.active
          ? `🏁 Гонка: чекпоинт ${race.cp + 1}/${flags.length} · ${race.t.toFixed(1)}с`
          : '🚗 Нажми R (или «Старт») — гонка по флажкам'
      } else if (goalsScored < 3) {
        objective = '⚽ Забей 3 гола в ворота на поле'
      } else if (coinsTaken < coins.length) {
        objective = '🪙 Собери все монеты по городу'
      } else {
        objective = '🏆 Всё выполнено! Отличная работа'
      }
      const state = {
        coins: coinsTaken, total: coins.length, goals: goalsScored, inCar,
        lap: race.active ? race.t : race.lastLap, best: race.best,
        cp: race.cp, cpTotal: flags.length, objective,
      }
      const str = JSON.stringify(state)
      if (str !== lastHudStr) { lastHudStr = str; hudPush.current(state) }
    }

    // ---------- Физика мяча ----------
    const updateBall = (dt) => {
      if (!soccer) return
      ballVel.y += GRAVITY * dt
      soccer.position.addScaledVector(ballVel, dt)
      if (soccer.position.y <= BALL_R) {
        soccer.position.y = BALL_R
        if (ballVel.y < 0) ballVel.y *= -0.5
        ballVel.x *= 0.97; ballVel.z *= 0.97
        if (Math.abs(ballVel.y) < 0.4) ballVel.y = 0
      }
      const speed = Math.hypot(ballVel.x, ballVel.z)
      if (speed > 0.001) {
        rollAxis.set(ballVel.z, 0, -ballVel.x).normalize()
        soccer.rotateOnWorldAxis(rollAxis, (speed * dt) / BALL_R)
      }
      // Гол? Мяч в створе (по X между штангами) и пересёк линию ворот (по Z)
      if (football) {
        for (const g of football.goals) {
          const inMouth = soccer.position.x > g.minX && soccer.position.x < g.maxX
          const crossed = g.side === 1
            ? soccer.position.z > g.z
            : soccer.position.z < g.z
          if (inMouth && crossed && Math.abs(soccer.position.z - g.z) < 1.2) {
            goalsScored++
            soccer.position.copy(ballHome); ballVel.set(0, 0, 0)
            pushHud()
            break
          }
        }
      }
    }
    const applyKick = () => {
      if (!soccer) return
      const facing = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw))
      const toBall = soccer.position.clone().sub(player.pos); toBall.y = 0
      if (toBall.length() < 2.0) {
        ballVel.x = facing.x * 11; ballVel.z = facing.z * 11; ballVel.y = 3.5
      }
    }

    // ---------- Машина ----------
    const updateCar = (dt) => {
      if (!car.group) return
      const ACCEL = 24, MAX_FWD = 30, MAX_REV = -9, STEER = 2.1, FRICTION = 1.1
      const t = touchRef.current
      let throttle = 0
      if (keys['KeyW'] || keys['ArrowUp']) throttle += 1
      if (keys['KeyS'] || keys['ArrowDown']) throttle -= 1
      if (t.active && Math.abs(t.my) > 0.2) throttle += -t.my
      throttle = Math.max(-1, Math.min(1, throttle))
      if (throttle !== 0) car.speed += throttle * ACCEL * dt
      else car.speed -= car.speed * Math.min(1, FRICTION * dt)
      car.speed = Math.max(MAX_REV, Math.min(MAX_FWD, car.speed))

      let steer = 0
      if (keys['KeyA'] || keys['ArrowLeft']) steer += 1
      if (keys['KeyD'] || keys['ArrowRight']) steer -= 1
      if (t.active && Math.abs(t.mx) > 0.15) steer += -t.mx
      const grip = Math.min(1, Math.abs(car.speed) / 4)
      car.heading += steer * STEER * dt * grip * Math.sign(car.speed || 1)

      const fwd = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading))
      car.pos.addScaledVector(fwd, car.speed * dt)

      for (const rk of colliders) {
        const dx = car.pos.x - rk.x, dz = car.pos.z - rk.z
        const d = Math.hypot(dx, dz), min = rk.r + car.radius
        if (d < min && d > 1e-4) {
          const push = (min - d) / d
          car.pos.x += dx * push; car.pos.z += dz * push
          car.speed *= 0.35
        }
      }
      if (soccer) {
        const dx = soccer.position.x - car.pos.x, dz = soccer.position.z - car.pos.z
        const d = Math.hypot(dx, dz), min = car.radius + BALL_R
        if (d < min && d > 1e-4) {
          const nx = dx / d, nz = dz / d
          soccer.position.x = car.pos.x + nx * min
          soccer.position.z = car.pos.z + nz * min
          const imp = Math.max(Math.abs(car.speed), 6)
          ballVel.x = nx * imp; ballVel.z = nz * imp; ballVel.y = 2.5
        }
      }

      car.group.position.copy(car.pos)
      car.group.rotation.y = car.heading + car.modelYaw
      player.pos.copy(car.pos)

      // Чекпоинты гонки
      if (race.active) {
        race.t += dt
        const f = flags[race.cp]
        if (f && Math.hypot(car.pos.x - f.x, car.pos.z - f.z) < TILE * 0.9) {
          race.cp++
          if (race.cp >= flags.length) {
            race.active = false
            race.lastLap = race.t
            if (!race.best || race.t < race.best) { race.best = race.t; saveBest(race.t) }
            highlightFlag(-1)
          } else {
            highlightFlag(race.cp)
          }
        }
        pushHud()
      }
    }

    // ---------- Ресайз ----------
    const resize = () => {
      const W = mount.clientWidth, H = mount.clientHeight
      renderer.setSize(W, H)
      camera.aspect = W / H
      camera.updateProjectionMatrix()
    }
    window.addEventListener('resize', resize)

    // ---------- Цикл ----------
    const clock = new THREE.Clock()
    const tmp = new THREE.Vector3()

    const tick = () => {
      const dt = Math.min(clock.getDelta(), 0.05)
      const t = touchRef.current

      // тач-кнопки (фронт)
      if (!spectator) {
        if (t.jump) { t.jump = false; doJump() }
        if (t.kick) { t.kick = false; doKick() }
        if (t.action) { t.action = false; if (inCar) startRace(); else tryEnterExitCar() }
      }

      const forward = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw))
      const right = new THREE.Vector3(-forward.z, 0, forward.x)
      const move = new THREE.Vector3()
      let running = false

      if (spectator) {
        ai.timer -= dt
        if (ai.mode === 'idle' && ai.timer <= 0) {
          const ang = Math.random() * Math.PI * 2
          const r = 3 + Math.random() * 6
          ai.target.set(Math.cos(ang) * r, 0, Math.sin(ang) * r)
          ai.run = Math.random() < 0.4
          ai.mode = 'move'; ai.timer = 2 + Math.random() * 2.5
        } else if (ai.mode === 'move') {
          const dir = tmp.subVectors(ai.target, player.pos); dir.y = 0
          if (dir.length() < 0.5 || ai.timer <= 0) { ai.mode = 'idle'; ai.timer = 1 + Math.random() * 2 }
          else { move.copy(dir.normalize()); running = ai.run }
        }
      } else if (!inCar) {
        if (keys['KeyW'] || keys['ArrowUp']) move.add(forward)
        if (keys['KeyS'] || keys['ArrowDown']) move.sub(forward)
        if (keys['KeyD'] || keys['ArrowRight']) move.add(right)
        if (keys['KeyA'] || keys['ArrowLeft']) move.sub(right)
        if (t.active) { move.addScaledVector(right, t.mx); move.addScaledVector(forward, -t.my) }
        running = keys['ShiftLeft'] || keys['ShiftRight'] || (t.active && Math.hypot(t.mx, t.my) > 0.85)
      }

      if (inCar) updateCar(dt)

      const moving = move.lengthSq() > 0.001
      if (moving) {
        move.normalize()
        const speed = running ? RUN_SPEED : WALK_SPEED
        player.pos.addScaledVector(move, speed * dt)
        const targetYaw = Math.atan2(move.x, move.z)
        let d = targetYaw - player.yaw
        d = Math.atan2(Math.sin(d), Math.cos(d))
        player.yaw += d * TURN_LERP
      }

      // прыжок
      if (!inCar && !phys.grounded) {
        phys.vy += GRAVITY * dt
        player.pos.y += phys.vy * dt
        if (player.pos.y <= 0) { player.pos.y = 0; phys.vy = 0; phys.grounded = true }
      }

      // пинок
      if (kick.armed) { kick.t -= dt; if (kick.t <= 0) { kick.armed = false; applyKick() } }

      if (kick.playing > 0) kick.playing -= dt
      else if (!phys.grounded) char?.play('jump')
      else if (moving) char?.play(running ? 'run' : 'walk')
      else char?.play('idle')

      // коллизии пешком
      if (!inCar) {
        const PR = 0.4
        for (const rk of colliders) {
          const dx = player.pos.x - rk.x, dz = player.pos.z - rk.z
          const d = Math.hypot(dx, dz), min = PR + rk.r
          if (d < min && d > 1e-4) {
            const push = (min - d) / d
            player.pos.x += dx * push; player.pos.z += dz * push
          }
        }
        if (soccer) {
          const dx = soccer.position.x - player.pos.x, dz = soccer.position.z - player.pos.z
          const d = Math.hypot(dx, dz), min = PR + BALL_R
          if (d < min && d > 1e-4) {
            const nx = dx / d, nz = dz / d
            soccer.position.x = player.pos.x + nx * min
            soccer.position.z = player.pos.z + nz * min
            const vpush = 3
            if (ballVel.x * nx + ballVel.z * nz < vpush) { ballVel.x = nx * vpush; ballVel.z = nz * vpush }
          }
        }
        // монеты
        for (const c of coins) {
          if (c.taken) continue
          c.mesh.rotation.y += dt * 2
          if (Math.hypot(player.pos.x - c.x, player.pos.z - c.z) < 1.3) {
            c.taken = true; c.mesh.visible = false; coinsTaken++
            pushHud()
          }
        }
      } else {
        for (const c of coins) if (!c.taken) c.mesh.rotation.y += dt * 2
      }

      if (char) {
        char.root.position.copy(player.pos)
        char.root.rotation.y = player.yaw
        char.update(dt)
      }
      updateBall(dt)

      // ----- Удалённые игроки -----
      if (!spectator) {
        const now = performance.now()
        for (const [id, rp] of remotes) {
          if (now - rp.lastSeen > 6000) { removeRemote(id); continue }
          if (!rp.ctrl) continue
          const k = Math.min(1, dt * 10)
          rp.ctrl.root.position.lerp(rp.target, k)
          let dy = rp.yaw - rp.ctrl.root.rotation.y
          dy = Math.atan2(Math.sin(dy), Math.cos(dy))
          rp.ctrl.root.rotation.y += dy * k
          rp.ctrl.play(rp.state === 'jump' ? 'run' : (rp.state || 'idle'))
          rp.ctrl.update(dt)
          if (rp.tag) rp.tag.position.set(rp.ctrl.root.position.x, rp.ctrl.height + 0.4, rp.ctrl.root.position.z)
        }
        // отправка своей позиции (троттлинг внутри net)
        if (net) {
          const st = inCar ? 'run'
            : (!phys.grounded ? 'jump' : (moving ? (running ? 'run' : 'walk') : 'idle'))
          net.sendPose({ x: player.pos.x, z: player.pos.z, yaw: player.yaw, state: st })
        }
      }

      // солнце-тень следует за игроком
      sun.position.set(player.pos.x + 30, 60, player.pos.z + 20)
      sun.target.position.copy(player.pos)

      // камера
      if (inCar) {
        const f = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading))
        camera.position.copy(car.pos).addScaledVector(f, -11).add(new THREE.Vector3(0, 5.5, 0))
        camera.lookAt(car.pos.x, car.pos.y + 1.4, car.pos.z)
      } else if (spectator) {
        const e = clock.elapsedTime * 0.15
        camera.position.set(Math.cos(e) * 18, 9, Math.sin(e) * 18)
        camera.lookAt(0, 1.2, 0)
      } else {
        const cp = camPitch
        const offset = new THREE.Vector3(
          Math.sin(camYaw) * Math.cos(cp), Math.sin(cp), Math.cos(camYaw) * Math.cos(cp)
        ).multiplyScalar(camDist)
        const head = tmp.copy(player.pos).add(new THREE.Vector3(0, 1.6, 0))
        camera.position.copy(head).add(offset)
        camera.lookAt(head)
      }

      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('resize', resize)
      dom.removeEventListener('mousedown', onMouseDown)
      dom.removeEventListener('contextmenu', onContext)
      dom.removeEventListener('touchstart', onTouchStart)
      dom.removeEventListener('touchmove', onTouchMove)
      dom.removeEventListener('touchend', onTouchEnd)
      document.exitPointerLock?.()
      net?.stop()
      for (const id of Array.from(remotes.keys())) removeRemote(id)
      renderer.dispose()
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement)
    }
  }, [onExit, spectator])

  return (
    <div className="game" ref={mountRef}>
      {loading && !error && (
        <div className="overlay">
          Загрузка города… {progress}%
          <div className="bar"><div className="bar-fill" style={{ width: progress + '%' }} /></div>
        </div>
      )}
      {error && <div className="overlay err">Ошибка: {error}</div>}

      {!spectator && !loading && !error && (
        <>
          <div className="hud-top">
            <span className="chip">🪙 {hud.coins}/{hud.total}</span>
            <span className="chip">⚽ {hud.goals}</span>
            {hud.best != null && <span className="chip">🏁 {hud.best.toFixed(1)}с</span>}
          </div>
          <div className="objective">{hud.objective}</div>
          <button className="exit-btn" onClick={onExit}>← Выход</button>
          <Chat />
          {isTouchDevice && (
            <TouchControls
              touchRef={touchRef}
              inCar={hud.inCar}
              onAction={() => { touchRef.current.action = true }}
              onJump={() => { touchRef.current.jump = true }}
              onKick={() => { touchRef.current.kick = true }}
            />
          )}
          {!isTouchDevice && (
            <div className="controls-hint">
              WASD — движение · Shift — бег · Пробел — прыжок · ПКМ — удар · F — сесть/выйти · R — гонка
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---- утилиты ----
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0
      ;[a[i], a[j]] = [a[j], a[i]]
  }
}
function loadBest() {
  try { const v = localStorage.getItem('bestLap'); return v ? parseFloat(v) : null } catch { return null }
}
function saveBest(v) {
  try { localStorage.setItem('bestLap', String(v)) } catch { /* игнор */ }
}
