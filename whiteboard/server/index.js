import { Server } from 'socket.io'

const io = new Server(3001, { cors: { origin: 'http://localhost:5173' } })

io.on('connection', (socket) => {
  socket.on('shape:add', (shape) => socket.broadcast.emit('shape:add', shape))
  socket.on('shape:remove', (id) => socket.broadcast.emit('shape:remove', id))
})

console.log('Server running on port 3001')