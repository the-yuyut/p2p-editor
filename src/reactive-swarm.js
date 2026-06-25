import { EventEmitter } from 'events'
import PeerSet from "./peer-set";
import Session from "./session";
import Peer from "./peer";
import { stablePeerId } from './peer-identity'
import debugLog from './debug-log'

class ReactiveSwarm extends EventEmitter {
  constructor(sessionId) {
    super()
    this.sessionId = sessionId
    this.peerId = stablePeerId(sessionId)
    this.session = null
    this.peers = new PeerSet()

    debugLog('swarm:init', {
      sessionId: this.sessionId,
      peerId: this.peerId
    })

    this.session = new Session(this.sessionId, this.peerId)

    this.session.on('session.new_peer_appeared', (peer, peerId) => {
      const user = new Peer(peerId, peer)
      this.peers.add(user)
      debugLog('swarm:peer:connected', {
        sessionId: this.sessionId,
        localPeerId: this.peerId,
        remotePeerId: peerId,
        peerCount: this.peers.length
      })
      this.emit('peer_connected', user)
    })

    this.session.on('session.peer_disconnected', (peer, peerId) => {
      const removed = this.peers.remove(peerId, peer)
      debugLog('swarm:peer:disconnected', {
        sessionId: this.sessionId,
        localPeerId: this.peerId,
        remotePeerId: peerId,
        peerCount: this.peers.length,
        removed
      })

      if (!removed) {
        return
      }

      this.emit('peer_disconnected', peer, peerId)
    })

    this.session.on('session.ready', () => {
      debugLog('swarm:ready', {
        sessionId: this.sessionId,
        peerId: this.peerId
      })
      this.emit('ready', this.sessionId, this.peerId)
    })
  }
}

export default ReactiveSwarm
