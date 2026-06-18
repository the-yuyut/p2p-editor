import { EventEmitter } from 'events'
import SignalhubSessionPeers from '../src/signalhub-session-peers'
import { deriveRelayTopic, deriveRelayKey, encryptPayload, decryptPayload } from '../src/relay-crypto'

// A fake signalhub that behaves like an in-memory message bus shared by every
// peer, while recording everything the relay server would be able to observe:
// the app/topic names it is asked to host and every broadcast that crosses it.
function createFakeSignalhub() {
  const bus = new EventEmitter()
  bus.setMaxListeners(0)
  const topics = []
  const broadcasts = []

  const createHub = (appName) => {
    topics.push(appName)

    return {
      broadcast(channel, message, callback) {
        broadcasts.push({ channel, message })
        setImmediate(() => bus.emit(channel, message))

        if (callback) {
          callback(null)
        }
      },
      subscribe(channels) {
        const subscription = new EventEmitter()
        const channelList = Array.isArray(channels) ? channels : [channels]
        const handlers = channelList.map((channel) => {
          const handler = (message) => subscription.emit('data', message)
          bus.on(channel, handler)
          return { channel, handler }
        })

        subscription.close = () => handlers.forEach(({ channel, handler }) => {
          bus.removeListener(channel, handler)
        })

        return subscription
      },
      close() {}
    }
  }

  return { createHub, topics, broadcasts }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

async function settle() {
  for (let i = 0; i < 8; i += 1) {
    await flush()
  }
}

describe('零知識中繼（signalhub 不存內容）', () => {
  let peerA
  let peerB

  afterEach(() => {
    if (peerA) {
      peerA.close()
    }
    if (peerB) {
      peerB.close()
    }
    peerA = null
    peerB = null
  })

  test('peers exchange messages without exposing plaintext content to the hub', async () => {
    const SESSION_ID = 'a1b2c3d4e5f6a7b8c9d0e1f2'
    const SECRET_CONTENT = '{"type":"DOCUMENT_SYNC","text":"top secret source code"}'
    const hub = createFakeSignalhub()

    peerA = new SignalhubSessionPeers(SESSION_ID, 'peer-a', 'http://hub', { createHub: hub.createHub })
    peerB = new SignalhubSessionPeers(SESSION_ID, 'peer-b', 'http://hub', { createHub: hub.createHub })

    let connectionToB = null
    peerA.on('peer', (connection, remotePeerId) => {
      if (remotePeerId === 'peer-b') {
        connectionToB = connection
      }
    })

    const receivedByB = []
    peerB.on('peer', (connection, remotePeerId) => {
      if (remotePeerId === 'peer-a') {
        connection.on('data', (payload) => receivedByB.push(payload))
      }
    })

    // Let the presence handshake connect the two peers through the fake hub.
    await settle()
    expect(connectionToB).not.toBeNull()

    connectionToB.send(SECRET_CONTENT)
    await settle()

    // The recipient, who holds the session secret, recovers the exact content.
    expect(receivedByB).toContain(SECRET_CONTENT)

    // The hub only ever saw ciphertext: nothing it relayed contains the plaintext
    // content, and it was never handed the raw session id as a routing topic.
    const everythingTheHubSaw = JSON.stringify({
      topics: hub.topics,
      broadcasts: hub.broadcasts
    })
    expect(everythingTheHubSaw).not.toContain('top secret source code')
    expect(everythingTheHubSaw).not.toContain('DOCUMENT_SYNC')
    expect(everythingTheHubSaw).not.toContain(SESSION_ID)

    // And a data frame really did cross the hub (so the assertions above are not
    // vacuously true because nothing was sent).
    const dataFrames = hub.broadcasts.filter(({ message }) => message.type === 'data')
    expect(dataFrames.length).toBeGreaterThan(0)
    dataFrames.forEach(({ message }) => {
      expect(message.payload).toHaveProperty('iv')
      expect(message.payload).toHaveProperty('authTag')
      expect(message.payload).toHaveProperty('ciphertext')
    })
  })

  test('the relay routing topic is a one-way hash of the session id', () => {
    const SESSION_ID = 'ffeeddccbbaa00112233'
    const hub = createFakeSignalhub()

    peerA = new SignalhubSessionPeers(SESSION_ID, 'peer-a', 'http://hub', { createHub: hub.createHub })

    expect(hub.topics).toEqual([deriveRelayTopic(SESSION_ID)])
    expect(hub.topics[0]).not.toContain(SESSION_ID)
  })
})

describe('relay payload encryption', () => {
  test('round-trips a payload for a peer holding the session secret', () => {
    const key = deriveRelayKey('session-secret')
    const envelope = encryptPayload(key, 'hello world')

    expect(envelope.ciphertext).not.toContain('hello world')
    expect(decryptPayload(key, envelope)).toBe('hello world')
  })

  test('cannot be decrypted with a key derived from a different session', () => {
    const envelope = encryptPayload(deriveRelayKey('session-one'), 'hello world')

    expect(() => decryptPayload(deriveRelayKey('session-two'), envelope)).toThrow()
  })
})
