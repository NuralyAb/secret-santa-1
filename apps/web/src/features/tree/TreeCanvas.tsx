import { useEffect, useRef } from 'react'
import { createTreeScene, type TreeCounts, type TreeScene } from './scene'

/** Lazy chunk: three.js loads only where the tree is shown (spec 034). */
export default function TreeCanvas({ counts, from, onFail }: { counts: TreeCounts; from: TreeCounts; onFail: () => void }) {
  const wrap = useRef<HTMLDivElement>(null)
  const scene = useRef<TreeScene | null>(null)
  const first = useRef({ counts, from, onFail })

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const { counts: now, from: start, onFail: fail } = first.current
    try {
      scene.current = createTreeScene(el, start)
      scene.current.update(now, true)
    } catch {
      fail() // no WebGL after all: the flat tree takes over
    }
    return () => {
      scene.current?.dispose()
      scene.current = null
    }
  }, [])

  const { total, bought, wrapped, received } = counts
  useEffect(() => {
    scene.current?.update({ total, bought, wrapped, received }, true)
  }, [total, bought, wrapped, received])

  return <div ref={wrap} className="tree-canvas" />
}
