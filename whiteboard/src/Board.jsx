import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

const params = new URLSearchParams(window.location.search)
let roomId = params.get('room')
if (!roomId) {
  roomId = crypto.randomUUID().slice(0, 8)
  params.set('room', roomId)
  window.history.replaceState(null, '', `?${params}`)
}

const name = sessionStorage.getItem('name') || window.prompt('Your name?') || 'Guest'
sessionStorage.setItem('name', name)

const socket = io(import.meta.env.VITE_SERVER_URL || 'http://localhost:3001', { auth: { roomId, name } })

function drawShape(ctx, shape) {
  ctx.beginPath()
  if (shape.type === 'pen') {
    ctx.moveTo(shape.points[0].x, shape.points[0].y)
    shape.points.forEach((p) => ctx.lineTo(p.x, p.y))
  } else {
    ctx.rect(shape.x, shape.y, shape.w, shape.h)
  }
  ctx.stroke()
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

function isHit(shape, p) {
  let path = shape.points
  if (shape.type === 'rect') {
    const { x, y, w, h } = shape
    path = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }]
  }
  return path.some((a, i) => distanceToSegment(p, a, path[i + 1] ?? a) < 8)
}

function moveShape(shape, dx, dy) {
  if (shape.type === 'rect') return { ...shape, x: shape.x + dx, y: shape.y + dy }
  return { ...shape, points: shape.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) }
}

const swap = (list, shape) => list.map((s) => (s.id === shape.id ? shape : s))
const sameSpot = (a, b) => JSON.stringify({ ...a, version: 0 }) === JSON.stringify({ ...b, version: 0 })

export default function Board() { 
  const canvasRef = useRef(null)
  const [tool, setTool] = useState('pen')
  const [shapes, setShapes] = useState([])
  const [draft, setDraft] = useState(null)
  const [drag, setDrag] = useState(null)
  const undoStack = useRef([])
  const redoStack = useRef([])
  const [cursors, setCursors ] = useState({})



  useEffect(() => {
    const add = (shape) => setShapes((prev) => [...prev, shape])
    const remove = (id) => setShapes((prev) => prev.filter((s) => s.id !== id))
    socket.on('shape:add', add)
    socket.on('shape:remove', remove)
    const update = (shape) => setShapes((prev) => swap(prev, shape))
    socket.on('shape:update', update)
    const showCursor = (c) => setCursors((prev) => ({ ...prev, [c.id]: c }))
    const hideCursor = (id) => setCursors((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    socket.on('cursor', showCursor)
    socket.on('cursor:leave', hideCursor)
    socket.emit('board:get', (saved) => setShapes(saved))
    return () => {
      socket.off('shape:add', add)
      socket.off('shape:remove', remove)
      socket.off('shape:update', update)
      socket.off('cursor', showCursor)
      socket.off('cursor:leave', hideCursor)
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    shapes.forEach((s) =>
      drawShape(ctx, drag?.shape.id === s.id ? moveShape(drag.shape, drag.dx, drag.dy) : s))
    if (draft) drawShape(ctx, draft)
  }, [shapes, draft, drag])

  const getPoint = (e) => ({ x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY })
  function erase(p) {
    const hits = shapes.filter((s) => isHit(s, p))
    hits.forEach((s) => socket.emit('shape:remove', s.id))
    hits.forEach((s) => record(s, null))
    setShapes((prev) => prev.filter((s) => !hits.includes(s)))
  }

    function record(before, after) {
    undoStack.current.push({ before, after })
    redoStack.current = []
  }

  function commitMove(moved) {
    setShapes((prev) => swap(prev, { ...moved, version: (moved.version ?? 0) + 1 }))
    socket.emit('shape:move', moved, ({ ok, shape }) => {
      if (ok) return
      setShapes((prev) => shape ? swap(prev, shape) : prev.filter((s) => s.id !== moved.id))
    })
  }

  function step(from, to) {
    if (!to) {
      socket.emit('shape:remove', from.id)
      setShapes((prev) => prev.filter((s) => s.id !== from.id))
    } else if (!from) {
      socket.emit('shape:add', to)
      setShapes((prev) => [...prev, to])
    } else {
      const current = shapes.find((s) => s.id === from.id)
      if (current && sameSpot(current, from)) commitMove({ ...to, version: current.version })
    }
  }

  function undo() {
    const action = undoStack.current.pop()
    if (!action) return
    step(action.after, action.before)
    redoStack.current.push(action)
  }

  function redo() {
    const action = redoStack.current.pop()
    if (!action) return
    step(action.before, action.after)
    undoStack.current.push(action)
  }

  function handleDown(e) {
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = getPoint(e)
    if (tool === 'eraser') return erase(p)
    if (tool === 'move') {
      const shape = [...shapes].reverse().find((s) => isHit(s, p))
      if (shape) setDrag({ shape, start: p, dx: 0, dy: 0 })
      return
    }
    const id = crypto.randomUUID()
    setDraft(tool === 'pen'
      ? { id, type: 'pen', points: [p] }
      : { id, type: 'rect', x: p.x, y: p.y, w: 0, h: 0 })
  }

  function handleMove(e) {
    const p = getPoint(e)
    socket.emit('cursor', p)
    if (drag) return setDrag({ ...drag, dx: p.x - drag.start.x, dy: p.y - drag.start.y })
    if (tool === 'eraser') {
    if (e.buttons === 1) erase(p)
      return
    }
    if (!draft) return
    setDraft(draft.type === 'pen'
      ? { ...draft, points: [...draft.points, p] }
      : { ...draft, w: p.x - draft.x, h: p.y - draft.y })
  }

  function handleUp() {
    if (drag) {
      const moved = moveShape(drag.shape, drag.dx, drag.dy)
      setDrag(null)
      if (!drag.dx && !drag.dy) return
      record(drag.shape, moved)
      commitMove(moved)
      return
    }
  if (!draft) return
    setShapes((prev) => [...prev, draft])
    socket.emit('shape:add', draft)
    record(null, draft)
    setDraft(null)
  }

  return (
    <div>
      {['pen', 'rect', 'eraser', 'move'].map((t) => (
        <button key={t} onClick={() => setTool(t)} disabled={tool === t}>{t}</button>
      ))}
      <button onClick={undo}>undo</button>
      <button onClick={redo}>redo</button>
      <br />
      <div style={{ position: 'relative', display: 'inline-block' }}>
      <canvas
        ref={canvasRef}
        width={900}
        height={550}
        style={{ border: '1px solid #999', touchAction: 'none' }}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
                onPointerUp={handleUp}
      />
      {Object.values(cursors).map((c) => (
        <span key={c.id} style={{ position: 'absolute', left: c.x, top: c.y, pointerEvents: 'none' }}>
          ➤ {c.name}
        </span>
      ))}
      </div>
    </div>
  )
}