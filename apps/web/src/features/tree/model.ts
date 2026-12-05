/**
 * N20 living tree (spec 034): the tree model. Pure geometry and layout, no DOM, no renderer,
 * so the gift layout can be checked outside the browser.
 *
 * The crown is rows of drooping branches around a trunk. The lowest row starts high enough
 * that gifts fit underneath; every gift is placed so it touches neither another gift,
 * nor the trunk, nor a branch.
 */
import * as THREE from 'three'

/** Stable pseudo-random in [0, 1): the same tree every time. */
export const rnd = (n: number) => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

// ---------- crown ----------

export const ROWS = 20
export const CROWN_BASE = 0.9 // lowest branches: gifts fit underneath
export const CROWN_TOP = 3.45
export const TOP_Y = CROWN_TOP + 0.33 // tip of the leader; the star sits on it
export const TRUNK_R = 0.19
const MAX_ROLL = 0.14
const LEN_JITTER = 0.12

export type Row = { y: number; len: number; droop: number; th: number; width: number; count: number }
export type Branch = { row: number; y: number; angle: number; len: number; droop: number; th: number; width: number; roll: number }

export function rowOf(i: number): Row {
  const t = i / (ROWS - 1)
  const len = 0.34 + 1.18 * (1 - t) ** 1.1
  return {
    y: CROWN_BASE + t * (CROWN_TOP - CROWN_BASE),
    len,
    droop: 0.12 + 0.2 * (1 - t), // lower branches hang more
    th: 0.06 + 0.08 * (1 - t),
    width: len * 0.55 + 0.1,
    count: Math.max(9, Math.round(9 + 11 * (1 - t))),
  }
}

export const BRANCHES: Branch[] = (() => {
  const out: Branch[] = []
  let seed = 0
  for (let i = 0; i < ROWS; i++) {
    const r = rowOf(i)
    for (let j = 0; j < r.count; j++, seed++) {
      out.push({
        row: i,
        y: r.y + (rnd(seed + 11) - 0.5) * 0.04,
        angle: ((j + (i % 2) * 0.5) / r.count) * Math.PI * 2 + i * 0.37 + (rnd(seed + 13) - 0.5) * 0.25,
        len: r.len * (1 - LEN_JITTER + rnd(seed + 17) * LEN_JITTER * 2),
        droop: r.droop + (rnd(seed + 19) - 0.5) * 0.06,
        th: r.th,
        width: r.width * (0.9 + rnd(seed + 23) * 0.2),
        roll: (rnd(seed + 29) - 0.5) * 2 * MAX_ROLL,
      })
    }
  }
  return out
})()

const euler = new THREE.Euler()
const quat = new THREE.Quaternion()

/** Where a branch sits: base at the trunk, pointing out at `angle`, tilted down by `droop`. */
export function branchMatrix(b: Branch, out: THREE.Matrix4, scale = 1, lift = 0): THREE.Matrix4 {
  euler.set(b.roll, b.angle, -b.droop, 'YZX') // roll about the branch, then droop, then turn around the trunk
  quat.setFromEuler(euler)
  const pos = new THREE.Vector3(Math.cos(b.angle) * 0.04, b.y + lift, -Math.sin(b.angle) * 0.04)
  return out.compose(pos, quat, new THREE.Vector3(b.len * scale, b.th * (lift ? 0.5 : 1), b.width * (lift ? 0.62 : 1)))
}

/** A point along a branch (0 at the trunk, 1 at the tip), on its centre line. */
export function alongBranch(b: Branch, t: number): THREE.Vector3 {
  const h = b.len * t * Math.cos(b.droop)
  return new THREE.Vector3(Math.cos(b.angle) * (h + 0.04), b.y - b.len * t * Math.sin(b.droop), -Math.sin(b.angle) * (h + 0.04))
}

/** One branch: a flattened six-sided cone, base at x = 0, tip at x = 1, unit width and thickness. */
export function frondGeometry(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.5, 1, 6, 3)
  g.rotateZ(-Math.PI / 2)
  g.translate(0.5, 0, 0)
  const pos = g.attributes.position
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v)
    if (x > 0.99 || x < 0.01) continue
    const k = Math.round(x * 100) * 31 + Math.round(Math.atan2(pos.getZ(v), pos.getY(v)) * 10)
    pos.setY(v, pos.getY(v) * (0.85 + rnd(k) * 0.3))
    pos.setZ(v, pos.getZ(v) * (0.85 + rnd(k + 1) * 0.3))
  }
  const ng = g.toNonIndexed()
  g.dispose()
  ng.computeVertexNormals()
  return ng
}

/** Height of the lowest branch underside above radius r: anything under it is clear. Infinity past the reach. */
export function clearanceAt(r: number): number {
  const BUMP = 1.15 // frond vertices are jittered up to 15% thicker and wider
  let best = Infinity
  for (let i = 0; i < 4; i++) {
    const row = rowOf(i)
    const len = row.len * (1 + LEN_JITTER)
    const droop = row.droop + 0.03
    if (r > len * Math.cos(droop - 0.06) + 0.04 + 0.06) continue // branches start 0.04 off the axis
    const along = Math.min(1, r / (len * Math.cos(droop)))
    const halfWidth = 0.5 * row.width * 1.1 * BUMP * (1 - along) // the cone narrows to the tip
    const y = row.y - 0.02 - r * Math.tan(droop) - row.th * 0.5 * BUMP * (1 - along) - halfWidth * Math.sin(MAX_ROLL) - 0.03
    best = Math.min(best, y)
  }
  return best
}

/** Lowest clearance anywhere between radius r0 and r1: a box spans a range, part of it may be under the tips. */
export function clearanceOver(r0: number, r1: number): number {
  let best = Infinity
  for (let r = Math.max(0, r0); r <= r1 + 1e-9; r += 0.02) best = Math.min(best, clearanceAt(r))
  return Math.min(best, clearanceAt(r1))
}

// ---------- garland and ornaments ----------

/** Ornament ball radius for a tree with n ornaments: big on a small group, smaller on a crowded tree. */
export const ornamentSize = (n: number) => Math.min(0.15, Math.max(0.08, 0.17 - n * 0.0016))

/** Ornament hooks: near branch tips, spread out; the first n of them cover the whole tree for any n. */
export function ornamentSlots(max: number): THREE.Vector3[] {
  const tips = BRANCHES.filter((b) => b.row >= 2 && b.row < ROWS - 3).map((b) => alongBranch(b, 0.84)) // not over the gifts, not on the thin top
  const order = tips.map((_, i) => i).sort((a, b) => ((a * 0.618034) % 1) - ((b * 0.618034) % 1))
  const picked: THREE.Vector3[] = []
  // The k-th ornament only shows on trees with more than k ornaments, so its balls are already smaller:
  // keep it two of those balls apart from every earlier one, and balls never touch.
  for (const i of order) {
    if (picked.length >= max) break
    const gap = 2 * ornamentSize(picked.length + 1) * 1.15 + 0.04
    if (picked.every((p) => p.distanceTo(tips[i]) > gap)) picked.push(tips[i])
  }
  return picked
}

// ---------- gifts ----------

/** Largest ornament (size 0.15) at the peak of its pop (x1.7): ball centre 1.25 sizes under the hook. */
export const ORNAMENT_R = 0.15 * 1.7
export const ORNAMENT_DROP = 0.15 * 1.25 + ORNAMENT_R // hook to the lowest point of the ball

export const LID_H = 0.06
export const BOW_H = 0.11 // bow above the lid
const GIFT_GAP = 0.035
const PREFERRED_R = 1.05 // half under the branches: visible and cosy

export type GiftSpot = { x: number; z: number; rot: number; w: number; d: number; h: number }

/**
 * Up to `max` gifts on the ground. Each one: no overlap with another gift (footprint circles
 * plus a gap), clear of the trunk, and short enough to stay under the lowest branches.
 */
export function giftLayout(max: number): GiftSpot[] {
  const N = 900
  const cands = Array.from({ length: N }, (_, i) => {
    const r = 0.45 + 1.85 * Math.sqrt((i + 0.5) / N)
    const a = i * 2.39996
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, r, used: false }
  }).sort((p, q) => Math.abs(p.r - PREFERRED_R) - Math.abs(q.r - PREFERRED_R))

  const hooks = ornamentSlots(60)
  const spots: (GiftSpot & { hd: number })[] = []
  for (let k = 0; k < max; k++) {
    const w = 0.24 + rnd(k + 320) * 0.2
    const d = 0.22 + rnd(k + 340) * 0.18
    const want = 0.18 + rnd(k + 330) * 0.22
    const hd = 0.5 * Math.hypot(w * 1.06, d * 1.06) // lid overhang included
    for (const c of cands) {
      if (c.used || c.r - hd < TRUNK_R + GIFT_GAP) continue
      if (spots.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < s.hd + hd + GIFT_GAP)) continue
      // under the lowest branches and under any ornament hanging above this spot
      let roof = clearanceOver(c.r - hd, c.r + hd)
      for (const o of hooks) {
        if (Math.hypot(o.x - c.x, o.z - c.z) < hd + ORNAMENT_R + GIFT_GAP) roof = Math.min(roof, o.y - ORNAMENT_DROP - GIFT_GAP)
      }
      const h = Math.min(want, roof - BOW_H)
      if (h < 0.15) continue
      c.used = true
      // faces the trunk, a little turned: neat, not robotic
      spots.push({ x: c.x, z: c.z, rot: -Math.atan2(c.z, c.x) + (rnd(k + 350) - 0.5) * 0.3, w, d, h, hd })
      break
    }
  }
  return spots.map(({ hd: _hd, ...s }) => s)
}

// ---------- decorations: garlands, beads, bows, candy canes, little stars ----------

/** Centre of the largest ornament ball under each hook (static, no pop). Decorations keep clear of these. */
export function ornamentBalls(): THREE.Vector3[] {
  return ornamentSlots(60).map((h) => new THREE.Vector3(h.x, h.y - 0.15 * 1.25, h.z))
}
const BALL_R = 0.15

/** Tip of every branch in a row, sorted around the trunk. */
function rowTips(row: number, along: number): { a: number; r: number; y: number }[] {
  return BRANCHES.filter((b) => b.row === row)
    .map((b) => {
      const p = alongBranch(b, along)
      return { a: Math.atan2(-p.z, p.x), r: Math.hypot(p.x, p.z), y: p.y }
    })
    .sort((p, q) => p.a - q.a)
}

/**
 * Swags: a string draped from tip to tip around a row, sagging between them, following the
 * crown's curve (not the chord, so it never cuts into the branches). Points that would touch
 * an ornament ball are dropped.
 */
export function swags(rows: number[], perSwag: number, sag: number, along: number, out = 1.03, clearance = 0.035): THREE.Vector3[] {
  const balls = ornamentBalls()
  const pts: THREE.Vector3[] = []
  for (const row of rows) {
    const tips = rowTips(row, along)
    for (let i = 0; i < tips.length; i++) {
      const p = tips[i]
      const q = tips[(i + 1) % tips.length]
      let da = q.a - p.a
      if (da <= 0) da += Math.PI * 2
      for (let k = 0; k < perSwag; k++) {
        const s = k / perSwag
        const a = p.a + da * s
        const r = (p.r + (q.r - p.r) * s) * out
        const y = p.y + (q.y - p.y) * s - sag * Math.sin(Math.PI * s)
        const v = new THREE.Vector3(Math.cos(a) * r, y, -Math.sin(a) * r)
        if (balls.every((b) => b.distanceTo(v) > BALL_R + clearance)) pts.push(v)
      }
    }
  }
  return pts
}

export type DecorSlot = { pos: THREE.Vector3; angle: number }

/** Spots on branch tips for bows, candy canes and stars: away from ornaments and from each other. */
export function decorSlots(count: number, seed: number, rows: [number, number]): DecorSlot[] {
  const balls = ornamentBalls()
  const cands = BRANCHES.filter((b) => b.row >= rows[0] && b.row <= rows[1])
    .map((b, i) => ({ b, key: rnd(i * 7 + seed) }))
    .sort((p, q) => p.key - q.key)
  const out: DecorSlot[] = []
  for (const { b } of cands) {
    if (out.length >= count) break
    const pos = alongBranch(b, 0.9)
    if (balls.some((c) => c.distanceTo(pos) < BALL_R + 0.16)) continue
    if (out.some((o) => o.pos.distanceTo(pos) < 0.45)) continue
    out.push({ pos, angle: b.angle })
  }
  return out
}
