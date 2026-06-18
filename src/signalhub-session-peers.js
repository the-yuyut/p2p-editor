import { EventEmitter } from 'events'
import signalhub from 'signalhub'
import debugLog from './debug-log'
import { deriveRelayKey, deriveRelayTopic, encryptPayload, decryptPayload } from './relay-crypto'

const ALL_CHANNEL = 'relay-all'
const PRESENCE_INTERVAL_MS = 5000
const RELAY_PEER_TTL_MS = PRESENCE_INTERVAL_MS * 3

class SignalhubRelayConnection extends EventEmitter {
  constructor(hub, localPeerId, remotePeerId, relayKey) {
    super()
    this.hub = hub
    this.localPeerId = localPeerId
    this.remotePeerId = remotePeerId
    this.relayKey = relayKey
    this.destroyed = false
  }

  send(payload) {
    if (this.destroyed) {
      return
    }

    this.hub.broadcast(peerChannel(this.remotePeerId), {
      type: 'data',
      from: this.localPeerId,
      to: this.remotePeerId,
      payload: encryptPayload(this.relayKey, payload)
    }, (error) => {
      if (!error) {
        return
      }

      debugLog('signalhub-relay:data:error', {
        localPeerId: this.localPeerId,
        remotePeerId: this.remotePeerId,
        message: error.message
      })
    })
  }

  receive(payload) {
    if (this.destroyed) {
      return
    }

    this.emit('data', payload)
  }

  destroy() {
    if (this.destroyed) {
      return
    }

    this.destroyed = true
    this.emit('close')
  }
}

class SignalhubSessionPeers extends EventEmitter {
  constructor(sessionId, peerId, hubUrl, options = {}) {
    super()
    this.sessionId = sessionId
    this.peerId = peerId
    this.hubUrl = hubUrl
    this.relayKey = deriveRelayKey(sessionId)
    this.relayTopic = deriveRelayTopic(sessionId)
    const createHub = options.createHub || ((appName, urls) => signalhub(appName, urls))
    this.hub = createHub(this.relayTopic, [
      hubUrl
    ])
    this.peers = new Map()
    this.peerLastSeenAt = new Map()
    this.subscription = null
    this.presenceInterval = null
    this.pruneInterval = null
    this.closed = false

    debugLog('signalhub-relay:init', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      hubUrl: this.hubUrl
    })

    this.subscription = this.hub.subscribe([
      ALL_CHANNEL,
      peerChannel(this.peerId)
    ])
    this.subscription.on('data', (message) => this.onMessage(message))
    this.subscription.on('error', (error) => {
      debugLog('signalhub-relay:subscribe:error', {
        sessionId: this.sessionId,
        peerId: this.peerId,
        message: error.message
      })
    })

    this.broadcastPresence('join')
    this.presenceInterval = setInterval(() => {
      this.broadcastPresence('join')
    }, PRESENCE_INTERVAL_MS)

    this.pruneInterval = setInterval(() => {
      this.pruneExpiredPeers()
    }, PRESENCE_INTERVAL_MS)
  }

  broadcastPresence(action, to) {
    if (this.closed) {
      return
    }

    const channel = to ? peerChannel(to) : ALL_CHANNEL

    this.hub.broadcast(channel, {
      type: 'presence',
      action,
      from: this.peerId,
      to
    }, (error) => {
      if (!error) {
        return
      }

      debugLog('signalhub-relay:presence:error', {
        sessionId: this.sessionId,
        peerId: this.peerId,
        action,
        to,
        message: error.message
      })
    })

    debugLog('signalhub-relay:presence:send', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      action,
      to,
      channel
    })
  }

  onMessage(message) {
    if (!message || message.from === this.peerId) {
      return
    }

    if (message.to && message.to !== this.peerId) {
      return
    }

    debugLog('signalhub-relay:message:received', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      type: message.type,
      action: message.action,
      from: message.from,
      to: message.to
    })

    this.notePeerSeen(message.from)

    if (message.type === 'presence') {
      this.onPresenceMessage(message)
      return
    }

    if (message.type === 'data') {
      let payload

      try {
        payload = decryptPayload(this.relayKey, message.payload)
      } catch (error) {
        debugLog('signalhub-relay:decrypt:error', {
          sessionId: this.sessionId,
          peerId: this.peerId,
          from: message.from,
          message: error.message
        })
        return
      }

      this.ensurePeer(message.from).receive(payload)
    }
  }

  onPresenceMessage(message) {
    if (message.action === 'leave') {
      this.disconnectPeer(message.from)
      return
    }

    this.ensurePeer(message.from)

    if (message.action === 'join') {
      this.broadcastPresence('ack', message.from)
    }
  }

  notePeerSeen(remotePeerId) {
    this.peerLastSeenAt.set(remotePeerId, Date.now())
  }

  pruneExpiredPeers() {
    const now = Date.now()

    this.peerLastSeenAt.forEach((lastSeenAt, remotePeerId) => {
      if (now - lastSeenAt <= RELAY_PEER_TTL_MS) {
        return
      }

      debugLog('signalhub-relay:peer:stale', {
        sessionId: this.sessionId,
        peerId: this.peerId,
        remotePeerId,
        ageMs: now - lastSeenAt
      })
      this.disconnectPeer(remotePeerId, 'stale')
    })
  }

  ensurePeer(remotePeerId) {
    const existingPeer = this.peers.get(remotePeerId)

    if (existingPeer) {
      return existingPeer
    }

    const peer = new SignalhubRelayConnection(this.hub, this.peerId, remotePeerId, this.relayKey)
    this.peers.set(remotePeerId, peer)
    this.notePeerSeen(remotePeerId)
    debugLog('signalhub-relay:peer:ensure', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      remotePeerId,
      peerCount: this.peers.size
    })
    this.emit('peer', peer, remotePeerId)

    return peer
  }

  disconnectPeer(remotePeerId, reason = 'leave') {
    const peer = this.peers.get(remotePeerId)

    if (!peer) {
      this.peerLastSeenAt.delete(remotePeerId)
      return
    }

    peer.destroy()
    this.peers.delete(remotePeerId)
    this.peerLastSeenAt.delete(remotePeerId)
    debugLog('signalhub-relay:peer:disconnect', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      remotePeerId,
      peerCount: this.peers.size,
      reason
    })
    this.emit('disconnect', peer, remotePeerId)
  }

  close() {
    if (this.closed) {
      return
    }

    this.broadcastPresence('leave')
    this.closed = true

    if (this.presenceInterval) {
      clearInterval(this.presenceInterval)
      this.presenceInterval = null
    }

    if (this.pruneInterval) {
      clearInterval(this.pruneInterval)
      this.pruneInterval = null
    }

    this.peers.forEach((peer) => peer.destroy())
    this.peers.clear()
    this.peerLastSeenAt.clear()
    this.hub.close()
  }
}

function peerChannel(peerId) {
  return `relay-${peerId}`
}

export default SignalhubSessionPeers
