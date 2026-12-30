import { Server } from 'socket.io'

const io = new Server(3001, { cors: { origin: 'http://localhost:5173' } })
const boards = new Map()

io.on('connection', (socket) => {
  const { roomId } = socket.handshake.auth
  if (!roomId) return socket.disconnect()
    socket.join(roomId)
  if (!boards.has(roomId)) boards.set(roomId, new Map())
  const board = boards.get(roomId)

  socket.on('board:get', (reply) => reply([...board.values()]))

  socket.on('shape:add', (shape) => {
    board.set(shape.id, shape)
    socket.to(roomId).emit('shape:add', shape)
  })

  socket.on('shape:remove', (id) => {
    board.delete(id)
    socket.to(roomId).emit('shape:remove', id)
  })
})

console.log('Server running on port 3001')