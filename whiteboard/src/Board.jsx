import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

const params = new URLSearchParams(window.location.search)
let roomId = params.get('room')
if (!roomId) {
  roomId = crypto.randomUUID().slice(0, 8)
  params.set('room', roomId)
  window.history.replaceState(null, '', `?${params}`)
}

const socket = io('http://localhost:3001', { auth: { roomId } })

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

export default function Board() {
  const canvasRef = useRef(null)
  const [tool, setTool] = useState('pen')
  const [shapes, setShapes] = useState([])
  const [draft, setDraft] = useState(null)

  useEffect(() => {
    const add = (shape) => setShapes((prev) => [...prev, shape])
    const remove = (id) => setShapes((prev) => prev.filter((s) => s.id !== id))
    socket.on('shape:add', add)
    socket.on('shape:remove', remove)
    socket.emit('board:get', (saved) => setShapes(saved))
    return () => {
      socket.off('shape:add', add)
      socket.off('shape:remove', remove)
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    shapes.forEach((s) => drawShape(ctx, s))
    if (draft) drawShape(ctx, draft)
  }, [shapes, draft])

  const getPoint = (e) => ({ x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY })
  function erase(p) {
    const hits = shapes.filter((s) => isHit(s, p))
    hits.forEach((s) => socket.emit('shape:remove', s.id))
    setShapes((prev) => prev.filter((s) => !hits.includes(s)))
  }

  function handleDown(e) {
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = getPoint(e)
    if (tool === 'eraser') return erase(p)
    const id = crypto.randomUUID()
    setDraft(tool === 'pen'
      ? { id, type: 'pen', points: [p] }
      : { id, type: 'rect', x: p.x, y: p.y, w: 0, h: 0 })
  }

  function handleMove(e) {
    const p = getPoint(e)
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
    if (!draft) return
    setShapes((prev) => [...prev, draft])
    socket.emit('shape:add', draft)
    setDraft(null)
  }

  return (
    <div>
      {['pen', 'rect', 'eraser'].map((t) => (
        <button key={t} onClick={() => setTool(t)} disabled={tool === t}>{t}</button>
      ))}
      <br />
      <canvas
        ref={canvasRef}
        width={900}
        height={550}
        style={{ border: '1px solid #999', touchAction: 'none' }}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
      />
    </div>
  )
}