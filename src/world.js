import * as THREE from 'three'

// ===== Параметры мира =====
export const TILE = 8            // размер одной клетки карты (ед.)
export const GN = 13             // клеток по стороне (нечётное — центр в (6,6))
const STEP = 3                   // дороги через каждые 3 клетки

// Модели Kenney (CC0). Ключ -> путь в /public/models
export const CITY_MODELS = {
  roadStraight: '/models/road-straight.glb',
  roadInter: '/models/road-intersection.glb',
  roadLights: '/models/road-straight-lightposts.glb',
  bldA: '/models/building-small-a.glb',
  bldB: '/models/building-small-b.glb',
  bldC: '/models/building-small-c.glb',
  bldD: '/models/building-small-d.glb',
  garage: '/models/building-garage.glb',
  trees: '/models/grass-trees.glb',
  treesTall: '/models/grass-trees-tall.glb',
  grass: '/models/grass.glb',
  pavement: '/models/pavement.glb',
  fountain: '/models/pavement-fountain.glb',
  coin: '/models/coin.glb',
  flag: '/models/flag.glb',
}

// Клетка -> мировые координаты (центр клетки)
export function cellToWorld(r, c) {
  const half = (GN - 1) / 2
  return { x: (c - half) * TILE, z: (r - half) * TILE }
}

const isRoad = (r, c) => r % STEP === 0 || c % STEP === 0
const buildingKeys = ['bldA', 'bldB', 'bldC', 'bldD']

// Тип квартала 4x4 (между линиями дорог). 'bld' здания, 'park' деревья,
// 'foot' футбольное поле, 'plaza' площадь с фонтаном, 'mix' здания+гараж.
const BLOCKS = [
  ['park', 'foot', 'bld', 'bld'],
  ['bld', 'plaza', 'bld', 'park'],
  ['mix', 'bld', 'bld', 'bld'],
  ['park', 'bld', 'mix', 'park'],
]

function blockType(r, c) {
  const br = Math.floor((r - 1) / STEP)
  const bc = Math.floor((c - 1) / STEP)
  return BLOCKS[Math.min(3, br)]?.[Math.min(3, bc)] || 'bld'
}

// Детерминированный псевдослучай (без Math.random — стабильная карта)
function rng(seed) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/**
 * Строит город. get(key) -> свежий клон модели (Group/Object3D).
 * Возвращает точки интереса для геймплея.
 */
export function buildCity({ scene, get, colliders }) {
  const rand = rng(1337)
  const footballCells = []
  const plazaCells = []
  const roadCells = []

  const place = (obj, x, z, s, ry = 0) => {
    obj.scale.setScalar(s)
    obj.rotation.y = ry
    obj.position.set(x, 0, z)
    obj.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true }
    })
    scene.add(obj)
    return obj
  }

  for (let r = 0; r < GN; r++) {
    for (let c = 0; c < GN; c++) {
      const { x, z } = cellToWorld(r, c)

      if (isRoad(r, c)) {
        const road = r % STEP === 0 && c % STEP === 0
        if (road) {
          place(get('roadInter'), x, z, TILE)
        } else {
          // horizontal road бежит вдоль X (модель по умолчанию),
          // vertical — повёрнута на 90°
          const vertical = c % STEP === 0
          // изредка вариант с фонарями
          const key = rand() < 0.18 ? 'roadLights' : 'roadStraight'
          place(get(key), x, z, TILE, vertical ? Math.PI / 2 : 0)
        }
        roadCells.push({ r, c, x, z, inter: road })
        continue
      }

      // Внутренняя клетка квартала
      const type = blockType(r, c)

      if (type === 'foot') {
        footballCells.push({ x, z })
        // поле застелим отдельно ниже (трава-основа уже есть)
        continue
      }
      if (type === 'plaza') {
        place(get('pavement'), x, z, TILE)
        plazaCells.push({ x, z })
        continue
      }
      if (type === 'park') {
        // трава + дерево, редко пусто
        place(get('grass'), x, z, TILE)
        if (rand() < 0.8) {
          const tall = rand() < 0.4
          place(get(tall ? 'treesTall' : 'trees'), x, z, TILE, rand() * Math.PI * 2)
          colliders.push({ x, z, r: 1.1 })
        }
        continue
      }

      // 'bld' / 'mix' — здание
      const isGarage = type === 'mix' && rand() < 0.35
      const key = isGarage ? 'garage' : buildingKeys[(rand() * buildingKeys.length) | 0]
      const ry = ((rand() * 4) | 0) * (Math.PI / 2)
      place(get(key), x, z, TILE, ry)
      colliders.push({ x, z, r: TILE * 0.46, box: true, hw: TILE * 0.46 })
    }
  }

  // ===== Площадь с фонтаном (в центре plaza-квартала) =====
  let fountain = null
  if (plazaCells.length) {
    const cx = plazaCells.reduce((a, p) => a + p.x, 0) / plazaCells.length
    const cz = plazaCells.reduce((a, p) => a + p.z, 0) / plazaCells.length
    fountain = place(get('fountain'), cx, cz, TILE)
    colliders.push({ x: cx, z: cz, r: 2.6 })
  }

  // ===== Футбольное поле =====
  let football = null
  if (footballCells.length) {
    const cx = footballCells.reduce((a, p) => a + p.x, 0) / footballCells.length
    const cz = footballCells.reduce((a, p) => a + p.z, 0) / footballCells.length
    football = buildFootball(scene, cx, cz, colliders)
  }

  return { football, fountain, roadCells, footballCells }
}

// Простое футбольное поле: зелёный газон, разметка, двое ворот
function buildFootball(scene, cx, cz, colliders) {
  const W = TILE * 1.85  // ширина (по X)
  const L = TILE * 1.9   // длина (по Z)

  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(W, L),
    new THREE.MeshStandardMaterial({ color: 0x3a8f3a, roughness: 1 })
  )
  pitch.rotation.x = -Math.PI / 2
  pitch.position.set(cx, 0.03, cz)
  pitch.receiveShadow = true
  scene.add(pitch)

  // Разметка (белые линии) через тонкие рамки
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const addLine = (w, l, x, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), lineMat)
    m.rotation.x = -Math.PI / 2
    m.position.set(x, 0.05, z)
    scene.add(m)
  }
  addLine(W, 0.15, cx, cz)                    // центральная линия
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.0, 2.15, 40), lineMat
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.set(cx, 0.05, cz)
  scene.add(ring)

  const goals = []
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })
  const GW = 5, GH = 2.4, GD = 1.6
  const makeGoal = (side) => {
    const g = new THREE.Group()
    const post = () => new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, GH, 8), postMat)
    const l = post(); l.position.set(-GW / 2, GH / 2, 0)
    const r = post(); r.position.set(GW / 2, GH / 2, 0)
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, GW, 8), postMat)
    bar.rotation.z = Math.PI / 2; bar.position.set(0, GH, 0)
    g.add(l, r, bar)
    // сетка (полупрозрачная)
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(GW, GH),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, side: THREE.DoubleSide })
    )
    net.position.set(0, GH / 2, -GD * side)
    g.add(net)
    g.position.set(cx, 0, cz + side * (L / 2 - 0.6))
    g.traverse((o) => { if (o.isMesh) o.castShadow = true })
    scene.add(g)
    // столбы — коллайдеры
    colliders.push({ x: cx - GW / 2, z: g.position.z, r: 0.3 })
    colliders.push({ x: cx + GW / 2, z: g.position.z, r: 0.3 })
    // зона гола
    goals.push({
      side,
      minX: cx - GW / 2 + 0.3, maxX: cx + GW / 2 - 0.3,
      z: g.position.z,
    })
  }
  makeGoal(1)
  makeGoal(-1)

  return { cx, cz, W, L, goals }
}
