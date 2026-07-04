import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js'

// Доступные скины. Все модели — CC0.
export const SKINS = [
  {
    id: 'classic', name: 'Классик', kind: 'fbx',
    base: '/idle.fbx',
    parts: { walk: '/walk.fbx', run: '/run.fbx', jump: '/jump.fbx', kick: '/kick.fbx' },
    color: '#c9a27a',
  },
  {
    id: 'robot', name: 'Робот', kind: 'glb', url: '/models/robot.glb',
    map: { idle: 'Idle', walk: 'Walking', run: 'Running', jump: 'Jump', kick: 'Punch' },
    color: '#6fbf73', yawOffset: Math.PI, // модель смотрит по -Z
  },
  {
    id: 'soldier', name: 'Солдат', kind: 'glb', url: '/models/soldier.glb',
    map: { idle: 'Idle', walk: 'Walk', run: 'Run' },
    color: '#4f6ea8', yawOffset: Math.PI,
  },
  {
    id: 'ninja', name: 'Ниндзя', kind: 'glb', url: '/models/xbot.glb',
    map: { idle: 'idle', walk: 'walk', run: 'run' },
    color: '#b7c0cc', yawOffset: Math.PI,
  },
]

export const getSkin = (id) => SKINS.find((s) => s.id === id) || SKINS[0]

const TARGET_HEIGHT = 1.75
const fbxLoader = new FBXLoader()
const gltfLoader = new GLTFLoader()
const loadFBX = (u) => new Promise((res, rej) => fbxLoader.load(u, res, undefined, rej))
const loadGLTF = (u) => new Promise((res, rej) => gltfLoader.load(u, res, undefined, rej))

function stripRoot(clip) {
  clip.tracks = clip.tracks.filter(
    (t) => !(t.name.endsWith('.position') && t.name.toLowerCase().includes('hips'))
  )
  return clip
}

// Кэш подготовленных скинов: id -> { proto, clips:{name:AnimationClip}, scale, yOffset }
const cache = {}

export async function preloadSkin(id) {
  if (cache[id]) return cache[id]
  const skin = getSkin(id)
  let proto, clips = {}

  if (skin.kind === 'fbx') {
    const base = await loadFBX(skin.base)
    proto = base
    if (base.animations[0]) clips.idle = base.animations[0]
    for (const [name, url] of Object.entries(skin.parts)) {
      const f = await loadFBX(url)
      if (f.animations[0]) clips[name] = stripRoot(f.animations[0])
    }
  } else {
    const g = await loadGLTF(skin.url)
    proto = g.scene
    const byName = {}
    for (const a of g.animations) byName[a.name] = a
    for (const [generic, clipName] of Object.entries(skin.map)) {
      if (byName[clipName]) clips[generic] = byName[clipName]
    }
  }

  // Нормализуем рост к ~1.75 ед и ставим ступни на y=0
  const box = new THREE.Box3().setFromObject(proto)
  const size = new THREE.Vector3(); box.getSize(size)
  const h = size.y || 1
  const scale = TARGET_HEIGHT / h
  const yOffset = -box.min.y * scale

  cache[id] = { proto, clips, scale, yOffset, skin }
  return cache[id]
}

/**
 * Создаёт независимый экземпляр персонажа (для игрока или удалённого клона).
 * root — Object3D, который надо добавить в сцену; двигать/поворачивать через него.
 */
export function makeCharacter(id) {
  const c = cache[id]
  if (!c) throw new Error('skin not preloaded: ' + id)

  const inner = skeletonClone(c.proto)
  inner.scale.setScalar(c.scale)
  inner.position.y = c.yOffset
  inner.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) { o.castShadow = true; o.frustumCulled = false }
  })

  const root = new THREE.Group()
  root.add(inner)

  const mixer = new THREE.AnimationMixer(inner)
  const actions = {}
  for (const [name, clip] of Object.entries(c.clips)) {
    const act = mixer.clipAction(clip)
    if (name === 'jump' || name === 'kick') { act.setLoop(THREE.LoopOnce); act.clampWhenFinished = true }
    actions[name] = act
  }
  let current = null
  if (actions.idle) { actions.idle.play(); current = 'idle' }

  const play = (name, restart = false) => {
    const a = actions[name]
    if (!a) return false
    if (current === name && !restart) return true
    a.reset().fadeIn(0.15).play()
    if (actions[current] && actions[current] !== a) actions[current].fadeOut(0.15)
    current = name
    return true
  }

  return {
    root,
    height: TARGET_HEIGHT,
    play,
    update: (dt) => mixer.update(dt),
    dispose: () => { mixer.stopAllAction(); root.removeFromParent() },
  }
}

// Спрайт с ником над головой
export function makeNameTag(text) {
  const canvas = document.createElement('canvas')
  canvas.width = 256; canvas.height = 64
  const ctx = canvas.getContext('2d')
  ctx.font = 'bold 30px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const label = String(text).slice(0, 16)
  // подложка
  const w = Math.min(250, ctx.measureText(label).width + 28)
  ctx.fillStyle = 'rgba(0,0,0,0.55)'
  roundRect(ctx, (256 - w) / 2, 8, w, 48, 12)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.fillText(label, 128, 33)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }))
  sprite.scale.set(1.6, 0.4, 1)
  sprite.renderOrder = 999
  return sprite
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
