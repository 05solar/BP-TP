import assert from 'node:assert/strict'
import { connect } from 'node:net'
import { once } from 'node:events'

for (const port of [9099, 8080]) {
  const socket = connect(port, '127.0.0.1')
  try {
    await once(socket, 'connect', { signal: AbortSignal.timeout(3000) })
    assert.equal(socket.remotePort, port)
    console.log('Firebase emulator TCP OK', port)
  } finally {
    socket.destroy()
  }
}
