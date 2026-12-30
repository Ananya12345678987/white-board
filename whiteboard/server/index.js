/* global process */
import { Server } from 'socket.io'
import { MongoClient } from 'mongodb'

const client = new MongoClient(process.env.MONGODB_URI)
await client.connect()
const saved = client.db('whiteboard').collection('boards')

const io = new Server(Number(process.env.PORT) || 3001, {
  cors: { origin: process.env.CLIENT_URL || 'http://localhost:5173' },
})

const boards = new Map()
const timers = new Map()

function scheduleSave(roomId) {
  clearTimeout(timers.get(roomId))
  timers.set(roomId, setTimeout(async () => {
    try {
      const shapes = [...boards.get(roomId).values()]
      await saved.updateOne({ _id: roomId }, { $set: { shapes } }, { upsert: true })
    } catch (err) {
      console.error('Save failed:', err.message)
    }
  }, 1000))
}

io.use(async (socket, next) => {
  const { roomId } = socket.handshake.auth
  try {
    if (roomId && !boards.has(roomId)) {
      const doc = await saved.findOne({ _id: roomId })
      if (!boards.has(roomId)) {
        boards.set(roomId, new Map((doc?.shapes ?? []).map((s) => [s.id, s])))
      }
    }
    next()
  } catch (err) {
    next(err)
  }
})

io.on('connection', (socket) => {
  const { roomId } = socket.handshake.auth
  if (!roomId) return socket.disconnect()
  socket.join(roomId)
  socket.onAny((event) => {
    if (event.startsWith('shape:')) scheduleSave(roomId)
  })
  const name = String(socket.handshake.auth.name || 'Guest').slice(0, 20)

  socket.on('cursor', (point) =>
    socket.to(roomId).volatile.emit('cursor', { ...point, id: socket.id, name }))
  socket.on('disconnect', () => socket.to(roomId).emit('cursor:leave', socket.id))
    if (!boards.has(roomId)) boards.set(roomId, new Map())
  const board = boards.get(roomId)

  socket.on('board:get', (reply) => reply([...board.values()]))

  socket.on('shape:add', (shape) => {
    board.set(shape.id, shape)
    socket.to(roomId).emit('shape:add', shape)
  })

    socket.on('shape:move', (moved, reply) => {
    const current = board.get(moved.id)
    if (!current || (current.version ?? 0) !== (moved.version ?? 0)) {
      return reply({ ok: false, shape: current ?? null })
    }
    const next = { ...moved, version: (moved.version ?? 0) + 1 }
    board.set(next.id, next)
    socket.to(roomId).emit('shape:update', next)
    reply({ ok: true })
  })

    socket.on('shape:remove', (id) => {
    board.delete(id)
    socket.to(roomId).emit('shape:remove', id)
  })
})

console.log('Server running on port 3001')