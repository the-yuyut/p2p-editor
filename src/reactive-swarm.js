import { EventEmitter } from 'events'
import ChangeLog from "./change-log";
import hypercore from "hypercore";
import ram from "random-access-memory";
import PeerSet from "./peer-set";
import Session from "./session";
import Peer from "./peer";

class ReactiveSwarm extends EventEmitter {
  constructor(sessionId) {
    super()
    this.changeLog = new ChangeLog(sessionId)
    this.session = null
    this.peers = new PeerSet()

    this.changeLog.on('change_log.loaded', (key) => {
      this.myLog = hypercore(ram, {valueEncoding: 'json'})

      this.myLog.on('ready', () => {
        const myKey = this.myLog.key.toString('hex')

        this.session = new Session(key, myKey)

        this.session.on('session.new_peer_appeared', (peer, peerId) => {
          const user = new Peer(peerId, peer)
          this.peers.add(user)
          this.emit('peer_connected', user)
        })

        this.session.on('session.peer_disconnected', (peer, peerId) => {
          this.peers.remove(peerId)
          this.emit('peer_disconnected', peer, peerId)
        })

        this.emit('ready', key, myKey)
      })
    })
  }
}

export default ReactiveSwarm
