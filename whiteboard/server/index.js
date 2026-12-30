import { Server } from 'socket.io'

const io = new Server(3001, { cors: { origin: 'http://localhost:5173' } })

io.on('connection', (socket) => {
  const { roomId } = socket.handshake.auth
  if (!roomId) return socket.disconnect()
  socket.join(roomId)

  socket.on('shape:add', (shape) => socket.to(roomId).emit('shape:add', shape))
  socket.on('shape:remove', (id) => socket.to(roomId).emit('shape:remove', id))
})

console.log('Server running on port 3001')