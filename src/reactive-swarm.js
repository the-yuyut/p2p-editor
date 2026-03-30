import { EventEmitter } from 'events'
import PeerSet from "./peer-set";
import Session from "./session";
import Peer from "./peer";
import { createPeerId } from './random-id'

class ReactiveSwarm extends EventEmitter {
  constructor(sessionId) {
    super()
    this.sessionId = sessionId
    this.peerId = createPeerId()
    this.session = null
    this.peers = new PeerSet()

    this.session = new Session(this.sessionId, this.peerId)

    this.session.on('session.new_peer_appeared', (peer, peerId) => {
      const user = new Peer(peerId, peer)
      this.peers.add(user)
      this.emit('peer_connected', user)
    })

    this.session.on('session.peer_disconnected', (peer, peerId) => {
      this.peers.remove(peerId)
      this.emit('peer_disconnected', peer, peerId)
    })

    this.session.on('session.ready', () => {
      this.emit('ready', this.sessionId, this.peerId)
    })
  }
}

export default ReactiveSwarm
