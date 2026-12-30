import { Server } from 'socket.io'

const io = new Server(3001, { cors: { origin: 'http://localhost:5173' } })
const boards = new Map()

io.on('connection', (socket) => {
  const { roomId } = socket.handshake.auth
  if (!roomId) return socket.disconnect()
  socket.join(roomId)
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