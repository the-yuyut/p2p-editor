import { EventEmitter } from 'events'
import webrtcSwarm from 'webrtc-swarm'
import  signalhub from 'signalhub'
import BrowserSessionPeers from './browser-session-peers'

const WEBRTC_CONFIG = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302'
      ]
    }
  ]
}

class Session extends EventEmitter {

  constructor(sessionId, uuid) {
    super()
    this.sessionId = sessionId
    this.browserPeers = new BrowserSessionPeers(this.sessionId, uuid)

    const hub = signalhub(this.sessionId, [
      process.env.SIGNALHUB_URL
    ])

    const sw = webrtcSwarm(hub, {
      uuid: uuid,
      config: WEBRTC_CONFIG
    })

    sw.on('peer', (peer, peerId) => {
      this.emit('session.new_peer_appeared', peer, peerId)
    })

    sw.on('disconnect', (peer, peerId) => {
      this.emit('session.peer_disconnected', peer, peerId)
    })

    this.browserPeers.on('peer', (peer, peerId) => {
      this.emit('session.new_peer_appeared', peer, peerId)
    })

    this.browserPeers.on('disconnect', (peer, peerId) => {
      this.emit('session.peer_disconnected', peer, peerId)
    })

    setImmediate(() => {
      this.emit('session.ready', this.sessionId)
    })
  }
}

export default Session
