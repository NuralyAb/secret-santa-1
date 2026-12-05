/**
 * N20 living tree (spec 034): a low-poly 3D tree in three.js, no React here.
 *
 * Ornaments are not people: ornament k lights when at least k+1 Santas bought a gift,
 * in a fixed order that never depends on who bought (constitution 1.1).
 */
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  BOW_H, BRANCHES, CROWN_BASE, LID_H, ROWS, TOP_Y, TRUNK_R,
  branchMatrix, decorSlots, frondGeometry, giftLayout, ornamentSize as sizeFor, ornamentSlots, rnd, swags,
} from './model'

export type TreeCounts = { total: number; bought: number; wrapped: number; received: number }
export type TreeScene = { update(c: TreeCounts, animate: boolean): void; dispose(): void }

const MAX_ORNAMENTS = 60
const MAX_GIFTS = 24
const AUTO_SPIN = 0.16 // rad/s when nobody drags
const LOOK_Y = 1.8

const ORNAMENT_COLORS = ['#f0c674', '#e0557e', '#ff9a4d', '#f4efe6', '#c8325e', '#9fd0ff']
const GIFT_COLORS = ['#8c1d40', '#1f6b45', '#f4efe6', '#c8325e', '#1f4f7a', '#d4a43a', '#5b2a86']
const RIBBON_COLORS = ['#f0c674', '#f0c674', '#c8325e', '#f4efe6', '#f0c674', '#8c1d40', '#f0c674']
const PINE_LOW = new THREE.Color('#0d3f2a')
const PINE_HIGH = new THREE.Color('#2a7d4f')
const SNOW = new THREE.Color('#eef3f8')
const DARK_GLASS = new THREE.Color('#2b2a35')

const easeOutBack = (x: number) => {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2
}

function radialTexture(stops: [number, string][]): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [at, color] of stops) gr.addColorStop(at, color)
  g.fillStyle = gr
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function starGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape()
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 2
    const r = k % 2 === 0 ? 0.26 : 0.11
    if (k === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 2 })
  g.center()
  return g
}

type Ornament = {
  node: THREE.Group
  ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>
  halo: THREE.Sprite
  color: THREE.Color
  level: number
  target: number
  startAt: number
  shown: boolean
  appear: number
  pop: number
  popPending: boolean
  phase: number
}

type Gift = { node: THREE.Group; shown: boolean; appear: number; startAt: number }

export function createTreeScene(container: HTMLElement, initial: TreeCounts): TreeScene {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const small = Math.min(window.innerWidth, window.innerHeight) < 700

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.95
  renderer.setClearColor(0x000000, 0)
  const canvas = renderer.domElement
  canvas.style.touchAction = 'pan-y'
  canvas.style.display = 'block'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  container.appendChild(canvas)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04)
  scene.environment = envTarget.texture

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50)
  const root = new THREE.Group()
  scene.add(root)

  const textures: THREE.Texture[] = []
  const glowTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.22, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']])
  const fadeTex = radialTexture([[0, '#ffffff'], [0.3, '#bfbfbf'], [1, '#000000']])
  const shadowTex = radialTexture([[0, '#ffffff'], [1, '#000000']])
  textures.push(glowTex, fadeTex, shadowTex)

  // ---------- light ----------
  scene.add(new THREE.HemisphereLight('#b8ccff', '#2a1420', 0.6))
  const moon = new THREE.DirectionalLight('#dfe8ff', 1.15)
  moon.position.set(-3, 5, 4)
  scene.add(moon)
  const warm = new THREE.PointLight('#ffb36b', 0.5, 5, 1.6)
  warm.position.set(0.4, 1.4, 1.6)
  scene.add(warm)
  const starLight = new THREE.PointLight('#ffd27a', 0, 4, 1.8)
  starLight.position.set(0, TOP_Y + 0.15, 0.4)
  root.add(starLight)

  // ---------- ground ----------
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(3.4, 48),
    new THREE.MeshStandardMaterial({ color: '#b9c8dc', roughness: 1, transparent: true, alphaMap: fadeTex, depthWrite: false }),
  )
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.7, 32),
    new THREE.MeshBasicMaterial({ color: '#0d1a2a', transparent: true, opacity: 0.35, alphaMap: shadowTex, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.004
  scene.add(shadow)

  // ---------- tree ----------
  const m4 = new THREE.Matrix4()
  const branchGeo = frondGeometry()
  const pine = new THREE.InstancedMesh(
    branchGeo,
    new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 0.85, envMapIntensity: 0.15 }),
    BRANCHES.length,
  )
  const c = new THREE.Color()
  BRANCHES.forEach((b, i) => {
    pine.setMatrixAt(i, branchMatrix(b, m4))
    c.copy(PINE_LOW).lerp(PINE_HIGH, b.row / (ROWS - 1) * 0.8 + rnd(i + 7000) * 0.2).multiplyScalar(0.85 + rnd(i + 7100) * 0.3)
    pine.setColorAt(i, c)
  })
  root.add(pine)
  // snow lying on top of most branches
  const snowy = BRANCHES.filter((_, i) => rnd(i + 7200) < 0.5)
  const snowCaps = new THREE.InstancedMesh(
    branchGeo,
    new THREE.MeshStandardMaterial({ color: SNOW, flatShading: true, roughness: 1, envMapIntensity: 0.3 }),
    snowy.length,
  )
  snowy.forEach((b, i) => snowCaps.setMatrixAt(i, branchMatrix(b, m4, 0.5 + rnd(i + 7300) * 0.2, b.th * 0.34)))
  root.add(snowCaps)
  // dark core, so gaps between branches show deep green, not the sky
  const core = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, TOP_Y - CROWN_BASE, 12),
    new THREE.MeshStandardMaterial({ color: '#082519', roughness: 1, flatShading: true }),
  )
  core.position.y = (TOP_Y + CROWN_BASE) / 2 - 0.05
  root.add(core)
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, TRUNK_R, CROWN_BASE + 0.4, 10),
    new THREE.MeshStandardMaterial({ color: '#5b3a29', roughness: 0.9, flatShading: true }),
  )
  trunk.position.y = (CROWN_BASE + 0.4) / 2
  root.add(trunk)

  // ---------- star ----------
  const starMat = new THREE.MeshStandardMaterial({ color: '#f0c674', emissive: '#ffc94d', emissiveIntensity: 0.12, metalness: 0.85, roughness: 0.25 })
  const star = new THREE.Mesh(starGeometry(), starMat)
  star.position.y = TOP_Y + 0.1
  root.add(star)
  const starHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffd27a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }))
  starHalo.position.copy(star.position)
  root.add(starHalo)
  let starLevel = 0
  let starTarget = 0

  // ---------- garlands: bulbs draped tip to tip, running lights, brighter as the group progresses ----------
  const BULB_COLORS = ['#ffd27a', '#ff4d5e', '#fff1d0', '#4fc3ff', '#6dff9a', '#ff9a4d', '#ff6fd3']
  const bulbPts = swags([3, 6, 9, 12, 15], small ? 4 : 5, 0.16, 0.93, 1.03, 0.03 + 0.03)
  const BULBS = bulbPts.length
  const bulbBase = bulbPts.map((_, k) => new THREE.Color(BULB_COLORS[k % BULB_COLORS.length]))
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), BULBS) // lit bulbs stay bright past tone mapping
  bulbPts.forEach((p, k) => {
    bulbs.setMatrixAt(k, m4.makeScale(0.022, 0.03, 0.022).setPosition(p))
    bulbs.setColorAt(k, bulbBase[k])
  })
  root.add(bulbs)
  const gPos = new Float32Array(BULBS * 3)
  const gCol = new Float32Array(BULBS * 3)
  bulbPts.forEach((p, k) => gPos.set([p.x, p.y, p.z], k * 3))
  const garlandGeo = new THREE.BufferGeometry()
  garlandGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3))
  garlandGeo.setAttribute('color', new THREE.BufferAttribute(gCol, 3))
  root.add(new THREE.Points(
    garlandGeo,
    new THREE.PointsMaterial({ size: 0.3, map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  ))

  // ---------- gold bead strings, deeper swags between the garlands ----------
  const beadPts = swags([4, 7, 10, 13], small ? 12 : 16, 0.24, 0.9, 1.02, 0.019 + 0.03)
  const beads = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshStandardMaterial({ color: '#e9c46a', metalness: 1, roughness: 0.22, envMapIntensity: 1.2 }),
    beadPts.length,
  )
  beadPts.forEach((p, k) => beads.setMatrixAt(k, m4.makeScale(0.019, 0.019, 0.019).setPosition(p)))
  root.add(beads)

  // ---------- bows, candy canes and little stars on branch tips ----------
  const slots = decorSlots(18, 11, [3, 15])
  const facing = new THREE.Quaternion()
  const placeAll = (mesh: THREE.InstancedMesh, list: typeof slots, drop: number) => {
    list.forEach((d, k) => {
      facing.setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.angle + Math.PI / 2) // faces out from the trunk
      mesh.setMatrixAt(k, m4.compose(d.pos.clone().setY(d.pos.y - drop), facing, new THREE.Vector3(1, 1, 1)))
    })
    root.add(mesh)
  }
  const loop = (side: number) => {
    const g = new THREE.TorusGeometry(0.045, 0.016, 8, 18)
    g.scale(1, 0.7, 1)
    g.rotateZ(side * 0.35)
    g.translate(side * 0.045, 0, 0)
    return g
  }
  const tail = (side: number) => {
    const g = new THREE.BoxGeometry(0.022, 0.09, 0.006)
    g.rotateZ(side * 0.3)
    g.translate(side * 0.02, -0.05, 0)
    return g
  }
  const bowParts = [loop(-1), loop(1), new THREE.SphereGeometry(0.022, 10, 8), tail(-1), tail(1)]
  const bowGeo = mergeGeometries(bowParts.map((g) => g.toNonIndexed()))
  bowParts.forEach((g) => g.dispose())
  const bowList = slots.filter((_, k) => k % 3 === 0)
  placeAll(new THREE.InstancedMesh(bowGeo, new THREE.MeshStandardMaterial({ color: '#b3123a', roughness: 0.55 }), bowList.length), bowList, -0.03)

  const stripes = document.createElement('canvas')
  stripes.width = 64
  stripes.height = 8
  const sg = stripes.getContext('2d')!
  sg.fillStyle = '#f7f3ee'
  sg.fillRect(0, 0, 64, 8)
  sg.fillStyle = '#d0142c'
  for (let x = 0; x < 64; x += 16) sg.fillRect(x, 0, 7, 8)
  const caneTex = new THREE.CanvasTexture(stripes)
  caneTex.colorSpace = THREE.SRGBColorSpace
  caneTex.wrapS = THREE.RepeatWrapping
  caneTex.repeat.set(5, 1)
  textures.push(caneTex)
  const caneGeo = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.22, 0), new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.012, 0.035, 0), new THREE.Vector3(0.04, 0.05, 0), new THREE.Vector3(0.068, 0.035, 0), new THREE.Vector3(0.078, 0.008, 0),
    ]),
    48, 0.011, 8,
  )
  caneGeo.translate(-0.04, -0.05, 0) // the hook sits on the branch
  const caneList = slots.filter((_, k) => k % 3 === 1)
  placeAll(new THREE.InstancedMesh(caneGeo, new THREE.MeshStandardMaterial({ map: caneTex, roughness: 0.3 }), caneList.length), caneList, 0)

  const miniStarGeo = starGeometry()
  miniStarGeo.scale(0.26, 0.26, 0.4)
  const starList = slots.filter((_, k) => k % 3 === 2)
  const miniStars = new THREE.InstancedMesh(
    miniStarGeo,
    new THREE.MeshStandardMaterial({ color: '#f0c674', emissive: '#ffcc55', emissiveIntensity: 0.35, metalness: 0.9, roughness: 0.25 }),
    starList.length,
  )
  placeAll(miniStars, starList, 0.08)

  let garlandLevel = 0.15
  let garlandTarget = 0.15

  // ---------- ornaments ----------
  const ballGeo = new THREE.SphereGeometry(1, 24, 16)
  const capGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.3, 10)
  const capMat = new THREE.MeshStandardMaterial({ color: '#d9b25c', metalness: 0.9, roughness: 0.3 })
  const ornaments: Ornament[] = ornamentSlots(MAX_ORNAMENTS).map((p, k) => {
    const node = new THREE.Group()
    node.position.copy(p)
    const color = new THREE.Color(ORNAMENT_COLORS[k % ORNAMENT_COLORS.length])
    const ball = new THREE.Mesh(
      ballGeo,
      new THREE.MeshStandardMaterial({ color: DARK_GLASS.clone(), emissive: color, emissiveIntensity: 0, metalness: 0.45, roughness: 0.2, envMapIntensity: 1 }),
    )
    const cap = new THREE.Mesh(capGeo, capMat)
    cap.position.y = 1.02
    ball.add(cap)
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    )
    node.add(ball, halo)
    node.visible = false
    root.add(node)
    return { node, ball, halo, color, level: 0, target: 0, startAt: 0, shown: false, appear: 0, pop: 0, popPending: false, phase: rnd(k + 900) * Math.PI * 2 }
  })
  let ornamentSize = 0.11

  // ---------- gifts under the tree ----------
  const boxGeo = new THREE.BoxGeometry(1, 1, 1)
  const loopGeo = new THREE.TorusGeometry(0.16, 0.06, 8, 18)
  const knotGeo = new THREE.SphereGeometry(0.03, 10, 8)
  const spots = giftLayout(MAX_GIFTS)
  // the camera backs off as gifts pile up further out: a close tree with few gifts, everything in view with many
  const BARE = 1.75
  let spread = BARE
  let spreadNow = BARE
  const gifts: Gift[] = spots.map((s, k) => {
    const paper = new THREE.MeshStandardMaterial({ color: GIFT_COLORS[k % GIFT_COLORS.length], roughness: 0.5, metalness: 0.08 })
    const ribbon = new THREE.MeshStandardMaterial({ color: RIBBON_COLORS[k % RIBBON_COLORS.length], roughness: 0.3, metalness: 0.45 })
    const part = (mat: THREE.Material, sx: number, sy: number, sz: number, y: number) => {
      const m = new THREE.Mesh(boxGeo, mat)
      m.scale.set(sx, sy, sz)
      m.position.y = y
      return m
    }
    const node = new THREE.Group()
    const body = s.h - LID_H
    node.add(
      part(paper, s.w, body, s.d, body / 2), // box stands on the ground: bottom at y = 0
      part(paper, s.w * 1.06, LID_H, s.d * 1.06, s.h - LID_H / 2), // lid, a little wider
      part(ribbon, s.w * 1.06 + 0.01, s.h + 0.008, 0.045, (s.h + 0.008) / 2),
      part(ribbon, 0.045, s.h + 0.008, s.d * 1.06 + 0.01, (s.h + 0.008) / 2),
    )
    for (const side of [-1, 1]) {
      const loop = new THREE.Mesh(loopGeo, ribbon)
      loop.scale.setScalar(0.3)
      loop.position.set(side * 0.045, s.h + 0.04, 0)
      loop.rotation.set(0, Math.PI / 2, side * -0.7)
      node.add(loop)
    }
    const knot = new THREE.Mesh(knotGeo, ribbon)
    knot.position.y = s.h + 0.02
    node.add(knot)
    node.position.set(s.x, 0, s.z)
    node.rotation.y = s.rot
    node.visible = false
    root.add(node)
    return { node, shown: false, appear: 0, startAt: 0 }
  })
  void BOW_H // the layout keeps BOW_H of room above every lid

  // ---------- falling snow ----------
  const SNOWFLAKES = small ? 180 : 320
  const sPos = new Float32Array(SNOWFLAKES * 3)
  const sSpeed = new Float32Array(SNOWFLAKES)
  for (let k = 0; k < SNOWFLAKES; k++) {
    sPos.set([(rnd(k + 2000) - 0.5) * 7, rnd(k + 3000) * 5.2, (rnd(k + 4000) - 0.5) * 5], k * 3)
    sSpeed[k] = 0.22 + rnd(k + 5000) * 0.35
  }
  const snowGeo = new THREE.BufferGeometry()
  snowGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3))
  const snow = new THREE.Points(
    snowGeo,
    new THREE.PointsMaterial({ size: 0.07, map: glowTex, color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }),
  )
  scene.add(snow) // not in root: snow does not spin with the tree

  // ---------- state from counts ----------
  function apply(c: TreeCounts, animate: boolean) {
    const now = performance.now()
    const total = Math.max(0, c.total)
    const n = Math.min(total, MAX_ORNAMENTS)
    const scale = total > 0 ? n / total : 0
    const lit = Math.min(n, Math.round(c.bought * scale))
    const glow = Math.min(lit, Math.round(c.wrapped * scale))
    ornamentSize = sizeFor(n)

    let lighting = 0
    let appearing = 0
    const stagger = (count: number) => (animate && !reduce ? Math.min(0.32, 3.2 / Math.max(1, count)) * 1000 : 0)
    const rising = ornaments.filter((o, k) => (k < glow ? 2 : k < lit ? 1 : 0) > o.target).length
    const newcomers = ornaments.filter((o, k) => k < n && !o.shown).length
    ornaments.forEach((o, k) => {
      const shown = k < n
      if (shown && !o.shown) {
        o.startAt = now + appearing++ * stagger(newcomers)
        o.node.visible = true
      }
      o.shown = shown
      const target = k < glow ? 2 : k < lit ? 1 : 0
      if (target > o.target) {
        o.startAt = Math.max(o.startAt, now + 350 + lighting++ * stagger(rising))
        o.popPending = animate && !reduce
      }
      o.target = target
      if (!animate || reduce) {
        o.level = target
        o.appear = shown ? 1 : 0
        o.startAt = 0
      }
    })

    const g = Math.min(c.received, MAX_GIFTS)
    const giftDelay = now + (animate ? 400 + lighting * stagger(rising) : 0)
    let k2 = 0
    gifts.forEach((gift, k) => {
      const shown = k < g
      if (shown && !gift.shown) {
        gift.startAt = giftDelay + k2++ * (animate && !reduce ? 180 : 0)
        gift.node.visible = true
      }
      gift.shown = shown
      if (!animate || reduce) gift.appear = shown ? 1 : 0
    })

    starTarget = total > 0 && c.received >= total ? 1 : 0
    spread = spots.slice(0, g).reduce((m, s) => Math.max(m, Math.hypot(s.x, s.z) + 0.53 * Math.hypot(s.w, s.d) + 0.1), BARE)
    if (!animate || reduce) spreadNow = spread
    garlandTarget = total > 0 ? 0.15 + 0.85 * (c.bought / total) : 0.15
    if (!animate || reduce) {
      starLevel = starTarget
      garlandLevel = garlandTarget
    }
  }
  apply(initial, false)

  // ---------- size ----------
  function fit() {
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    placeCamera()
  }
  function placeCamera() {
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const dist = Math.max(2.42 / tan, spreadNow / (tan * camera.aspect))
    camera.position.set(0, LOOK_Y + dist * 0.16, dist)
    camera.lookAt(0, LOOK_Y, 0)
    camera.updateProjectionMatrix()
  }
  fit()
  const resize = new ResizeObserver(fit)
  resize.observe(container)

  // ---------- drag to spin, tap to whirl ----------
  let spin = reduce ? 0 : AUTO_SPIN
  let dragging = false
  let lastX = 0
  let lastT = 0
  let moved = 0
  const onDown = (e: PointerEvent) => {
    dragging = true
    lastX = e.clientX
    lastT = performance.now()
    moved = 0
    canvas.setPointerCapture?.(e.pointerId)
  }
  const onMove = (e: PointerEvent) => {
    if (!dragging) return
    const now = performance.now()
    const dx = e.clientX - lastX
    moved += Math.abs(dx)
    root.rotation.y += dx * 0.011
    spin = (dx * 0.011) / Math.max(0.008, (now - lastT) / 1000)
    lastX = e.clientX
    lastT = now
  }
  const onUp = () => {
    if (!dragging) return
    dragging = false
    if (moved < 6) spin += reduce ? 0 : 5 // a tap: the tree whirls and settles
    spin = Math.max(-8, Math.min(8, spin))
  }
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onUp)

  // ---------- loop: only while visible ----------
  const clock = new THREE.Timer()
  let raf = 0
  let timer = 0

  // Adaptive quality: a slow device (no GPU, software WebGL) gets fewer pixels, then fewer frames,
  // so the tree never makes the rest of the screen sluggish.
  let quality = 0
  let probeFrames = 0
  let probeStart = 0
  const PROBE = 8
  function degrade() {
    quality++
    if (quality === 1) {
      renderer.setPixelRatio(1)
      fit()
    } else {
      snow.visible = false // 12 fps from now on, without falling snow
    }
  }
  function schedule() {
    if (quality >= 2) timer = window.setTimeout(() => (raf = requestAnimationFrame(frame)), 70)
    else raf = requestAnimationFrame(frame)
  }
  function unschedule() {
    cancelAnimationFrame(raf)
    clearTimeout(timer)
  }
  let inView = true
  let running = false
  const tmp = new THREE.Color()

  function frame() {
    schedule()
    if (quality < 2) {
      const at = performance.now()
      if (probeFrames === 0) probeStart = at
      if (++probeFrames > PROBE) {
        if ((at - probeStart) / PROBE > 40) degrade() // under 25 fps
        probeFrames = 0
      }
    }
    clock.update()
    const dt = Math.min(clock.getDelta(), 0.05)
    const t = clock.getElapsed()
    const now = performance.now()
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)

    if (!dragging) {
      spin += ((reduce ? 0 : AUTO_SPIN) - spin) * ease(1.4)
      root.rotation.y += spin * dt
    }

    for (const o of ornaments) {
      if (!o.node.visible) continue
      const started = now >= o.startAt
      if (started) {
        o.appear = Math.min(1, Math.max(0, o.appear + (o.shown ? dt : -dt) * 2.6))
        if (o.popPending) {
          o.pop = 1
          o.popPending = false
        }
        o.level += (o.target - o.level) * (reduce ? 1 : ease(5))
      }
      o.pop *= Math.exp(-dt * 3.2)
      if (!o.shown && o.appear <= 0) {
        o.node.visible = false
        continue
      }
      const lit = Math.min(1, Math.max(0, o.level))
      const glow = Math.min(1, Math.max(0, o.level - 1))
      const pulse = reduce ? 0 : glow * 0.22 * Math.sin(t * 2.4 + o.phase)
      const size = ornamentSize * easeOutBack(o.appear) * (1 + o.pop * 0.7)
      o.ball.scale.setScalar(size)
      o.ball.position.y = -size * 1.25 // hangs from the hook on the branch
      o.halo.position.y = o.ball.position.y
      const m = o.ball.material
      m.color.copy(DARK_GLASS).lerp(o.color, lit)
      m.emissiveIntensity = lit * 0.55 + glow * 1.2 + pulse + o.pop * 1.5
      m.roughness = 0.2 - glow * 0.1
      o.halo.material.opacity = Math.min(1, lit * 0.32 + glow * 0.55 + o.pop * 0.6 + pulse * 0.5)
      o.halo.scale.setScalar(size * (4.2 + glow * 3 + o.pop * 4) * (1 + pulse))
    }

    for (const g of gifts) {
      if (!g.node.visible) continue
      if (now >= g.startAt) g.appear = Math.min(1, Math.max(0, g.appear + (g.shown ? dt : -dt) * 2.2))
      if (!g.shown && g.appear <= 0) {
        g.node.visible = false
        continue
      }
      g.node.scale.setScalar(Math.max(0.001, easeOutBack(g.appear)))
    }

    if (Math.abs(spread - spreadNow) > 1e-3) {
      spreadNow += (spread - spreadNow) * ease(1.2)
      placeCamera()
    }

    starLevel += (starTarget - starLevel) * (reduce ? 1 : ease(2))
    starMat.emissiveIntensity = 0.12 + starLevel * 2.4
    starHalo.material.opacity = starLevel * (0.85 + (reduce ? 0 : 0.15 * Math.sin(t * 3)))
    starHalo.scale.setScalar(0.9 + starLevel * 0.9)
    starLight.intensity = starLevel * 4
    if (!reduce) star.rotation.y += dt * (0.25 + starLevel * 1.1)

    garlandLevel += (garlandTarget - garlandLevel) * (reduce ? 1 : ease(1.5))
    for (let k = 0; k < BULBS; k++) {
      const tw = reduce ? 1 : 0.5 + 0.5 * Math.sin(t * 2.2 - k * 0.55) // running lights
      tmp.copy(bulbBase[k]).multiplyScalar(0.12 + garlandLevel * (0.9 + 1.1 * tw))
      bulbs.setColorAt(k, tmp)
      tmp.copy(bulbBase[k]).multiplyScalar(garlandLevel * (0.5 + 1.2 * tw))
      gCol[k * 3] = tmp.r
      gCol[k * 3 + 1] = tmp.g
      gCol[k * 3 + 2] = tmp.b
    }
    if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true
    garlandGeo.attributes.color.needsUpdate = true
    warm.intensity = 0.35 + garlandLevel * 2.2

    if (!reduce) {
      for (let k = 0; k < SNOWFLAKES; k++) {
        let y = sPos[k * 3 + 1] - sSpeed[k] * dt
        if (y < 0) y += 5.2
        sPos[k * 3 + 1] = y
        sPos[k * 3] += Math.sin(t * 0.7 + k) * dt * 0.08
      }
      snowGeo.attributes.position.needsUpdate = true
    }

    renderer.render(scene, camera)
  }

  function sync() {
    const want = ready && inView && document.visibilityState === 'visible'
    if (want && !running) {
      running = true
      clock.update() // no jump after a pause
      probeFrames = 0
      schedule()
    } else if (!want && running) {
      running = false
      unschedule()
    }
  }
  const io = new IntersectionObserver(([e]) => {
    inView = e.isIntersecting
    sync()
  })
  io.observe(container)
  document.addEventListener('visibilitychange', sync)
  // Compile shaders off the main thread where the browser can (KHR_parallel_shader_compile), then start.
  let ready = false
  let disposed = false
  renderer
    .compileAsync(scene, camera)
    .catch(() => undefined)
    .then(() => {
      if (disposed) return
      ready = true
      sync()
    })

  return {
    update: apply,
    dispose() {
      disposed = true
      running = false
      unschedule()
      io.disconnect()
      resize.disconnect()
      document.removeEventListener('visibilitychange', sync)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      const geos = new Set<THREE.BufferGeometry>()
      const mats = new Set<THREE.Material>()
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.geometry) geos.add(m.geometry)
        if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x))
      })
      geos.forEach((g) => g.dispose())
      mats.forEach((m) => m.dispose())
      textures.forEach((t) => t.dispose())
      envTarget.dispose()
      pmrem.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
