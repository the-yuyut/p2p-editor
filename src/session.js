import { EventEmitter } from 'events'
import  signalhub from 'signalhub'
import BrowserSessionPeers from './browser-session-peers'
import SignalhubSessionPeers from './signalhub-session-peers'
import signalhubUrl from './signalhub-url'
import debugLog, { enableWebrtcDebugLog } from './debug-log'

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

function peerDebugState(peer) {
  const peerConnection = peer && peer._pc
  const channel = peer && peer._channel

  return {
    destroyed: peer && peer.destroyed,
    connected: peer && peer.connected,
    initiator: peer && peer.initiator,
    localAddress: peer && peer.localAddress,
    localPort: peer && peer.localPort,
    remoteAddress: peer && peer.remoteAddress,
    remotePort: peer && peer.remotePort,
    iceConnectionState: peerConnection && peerConnection.iceConnectionState,
    iceGatheringState: peerConnection && peerConnection.iceGatheringState,
    signalingState: peerConnection && peerConnection.signalingState,
    connectionState: peerConnection && peerConnection.connectionState,
    dataChannelReadyState: channel && channel.readyState
  }
}

class Session extends EventEmitter {

  constructor(sessionId, uuid) {
    super()
    enableWebrtcDebugLog()
    const webrtcSwarm = require('webrtc-swarm')

    this.sessionId = sessionId
    this.browserPeers = new BrowserSessionPeers(this.sessionId, uuid)
    const hubUrl = signalhubUrl()
    this.signalhubPeers = new SignalhubSessionPeers(this.sessionId, uuid, hubUrl)

    debugLog('session:init', {
      sessionId: this.sessionId,
      peerId: uuid,
      signalhubUrl: hubUrl
    })

    const hub = signalhub(this.sessionId, [
      hubUrl
    ])

    if (hub && hub.on) {
      hub.on('error', (error) => {
        debugLog('signalhub:error', {
          sessionId: this.sessionId,
          peerId: uuid,
          message: error.message
        })
      })
    }

    const sw = webrtcSwarm(hub, {
      uuid: uuid,
      config: WEBRTC_CONFIG
    })

    sw.on('peer', (peer, peerId) => {
      peer.on('iceConnectionStateChange', (iceGatheringState, iceConnectionState) => {
        debugLog('webrtc:ice-state', {
          sessionId: this.sessionId,
          localPeerId: uuid,
          remotePeerId: peerId,
          iceGatheringState,
          iceConnectionState,
          state: peerDebugState(peer)
        })
      })

      peer.on('signalingStateChange', (signalingState) => {
        debugLog('webrtc:signaling-state', {
          sessionId: this.sessionId,
          localPeerId: uuid,
          remotePeerId: peerId,
          signalingState,
          state: peerDebugState(peer)
        })
      })

      peer.once('close', () => {
        debugLog('webrtc:peer:close', {
          sessionId: this.sessionId,
          localPeerId: uuid,
          remotePeerId: peerId,
          state: peerDebugState(peer)
        })
      })

      peer.once('error', (error) => {
        debugLog('webrtc:peer:error', {
          sessionId: this.sessionId,
          localPeerId: uuid,
          remotePeerId: peerId,
          message: error.message,
          state: peerDebugState(peer)
        })
      })

      debugLog('webrtc:peer:connected', {
        sessionId: this.sessionId,
        localPeerId: uuid,
        remotePeerId: peerId
      })
      this.emit('session.new_peer_appeared', peer, peerId)
    })

    sw.on('disconnect', (peer, peerId) => {
      debugLog('webrtc:peer:disconnected', {
        sessionId: this.sessionId,
        localPeerId: uuid,
        remotePeerId: peerId,
        state: peerDebugState(peer)
      })
      this.emit('session.peer_disconnected', peer, peerId)
    })

    this.browserPeers.on('peer', (peer, peerId) => {
      debugLog('browser-peer:connected', {
        sessionId: this.sessionId,
        localPeerId: uuid,
        remotePeerId: peerId
      })
      this.emit('session.new_peer_appeared', peer, peerId)
    })

    this.browserPeers.on('disconnect', (peer, peerId) => {
      debugLog('browser-peer:disconnected', {
        sessionId: this.sessionId,
        localPeerId: uuid,
        remotePeerId: peerId
      })
      this.emit('session.peer_disconnected', peer, peerId)
    })

    this.signalhubPeers.on('peer', (peer, peerId) => {
      debugLog('signalhub-relay:connected', {
        sessionId: this.sessionId,
        localPeerId: uuid,
        remotePeerId: peerId
      })
      this.emit('session.new_peer_appeared', peer, peerId)
    })

    this.signalhubPeers.on('disconnect', (peer, peerId) => {
      debugLog('signalhub-relay:disconnected', {
        sessionId: this.sessionId,
        localPeerId: uuid,
        remotePeerId: peerId
      })
      this.emit('session.peer_disconnected', peer, peerId)
    })

    setImmediate(() => {
      debugLog('session:ready', {
        sessionId: this.sessionId,
        peerId: uuid
      })
      this.emit('session.ready', this.sessionId)
    })
  }
}

export default Session
