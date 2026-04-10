import { EventEmitter } from 'events'
import debugLog from './debug-log'

class LocalPeerConnection extends EventEmitter {
  constructor(channel, localPeerId, remotePeerId) {
    super()
    this.channel = channel
    this.localPeerId = localPeerId
    this.remotePeerId = remotePeerId
    this.destroyed = false
  }

  send(payload) {
    if (this.destroyed) {
      return
    }

    this.channel.postMessage({
      type: 'data',
      from: this.localPeerId,
      to: this.remotePeerId,
      payload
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

class BrowserSessionPeers extends EventEmitter {
  constructor(sessionId, peerId) {
    super()
    this.sessionId = sessionId
    this.peerId = peerId
    this.peers = new Map()
    this.channel = null
    this.beforeUnloadHandler = null

    if (typeof BroadcastChannel === 'undefined') {
      debugLog('browser-peers:unsupported', {
        sessionId: this.sessionId,
        peerId: this.peerId
      })
      return
    }

    this.channel = new BroadcastChannel(`p2p-editor:${this.sessionId}`)
    this.channel.onmessage = (event) => this.onMessage(event.data)

    debugLog('browser-peers:init', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      channel: `p2p-editor:${this.sessionId}`
    })

    if (typeof window !== 'undefined') {
      this.beforeUnloadHandler = () => this.broadcastPresence('leave')
      window.addEventListener('beforeunload', this.beforeUnloadHandler)
    }

    this.broadcastPresence('join')
  }

  broadcastPresence(action, to) {
    if (!this.channel) {
      return
    }

    this.channel.postMessage({
      type: 'presence',
      action,
      from: this.peerId,
      to
    })

    debugLog('browser-peers:presence:send', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      action,
      to
    })
  }

  onMessage(message) {
    if (!message || message.from === this.peerId) {
      return
    }

    debugLog('browser-peers:message:received', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      type: message.type,
      action: message.action,
      from: message.from,
      to: message.to
    })

    if (message.to && message.to !== this.peerId) {
      return
    }

    if (message.type === 'presence') {
      this.onPresenceMessage(message)
      return
    }

    if (message.type === 'data') {
      this.ensurePeer(message.from).receive(message.payload)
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

  ensurePeer(remotePeerId) {
    const existingPeer = this.peers.get(remotePeerId)

    if (existingPeer) {
      return existingPeer
    }

    const peer = new LocalPeerConnection(this.channel, this.peerId, remotePeerId)
    this.peers.set(remotePeerId, peer)
    debugLog('browser-peers:peer:ensure', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      remotePeerId,
      peerCount: this.peers.size
    })
    this.emit('peer', peer, remotePeerId)

    return peer
  }

  disconnectPeer(remotePeerId) {
    const peer = this.peers.get(remotePeerId)

    if (!peer) {
      return
    }

    peer.destroy()
    this.peers.delete(remotePeerId)
    debugLog('browser-peers:peer:disconnect', {
      sessionId: this.sessionId,
      peerId: this.peerId,
      remotePeerId,
      peerCount: this.peers.size
    })
    this.emit('disconnect', peer, remotePeerId)
  }

  close() {
    if (!this.channel) {
      return
    }

    this.broadcastPresence('leave')

    if (typeof window !== 'undefined' && this.beforeUnloadHandler) {
      window.removeEventListener('beforeunload', this.beforeUnloadHandler)
    }

    this.peers.forEach((peer) => peer.destroy())
    this.peers.clear()
    this.channel.close()
    this.channel = null
  }
}

export default BrowserSessionPeers
