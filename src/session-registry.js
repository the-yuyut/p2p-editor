import { EventEmitter } from 'events'
import signalhub from 'signalhub'

const REGISTRY_APP = 'p2p-editor-session-directory'
const REGISTRY_CHANNEL = 'sessions'
const HEARTBEAT_INTERVAL_MS = 10000
const SESSION_TTL_MS = HEARTBEAT_INTERVAL_MS * 3

class SessionRegistry extends EventEmitter {

  constructor(currentSessionId) {
    super()
    this.currentSessionId = currentSessionId
    this.sessions = new Map()
    this.getSessionData = null
    this.heartbeatInterval = null
    this.pruneInterval = null

    this.hub = signalhub(REGISTRY_APP, [
      process.env.SIGNALHUB_URL
    ])

    this.subscription = this.hub.subscribe(REGISTRY_CHANNEL)
    this.subscription.on('data', (message) => this.onSessionAnnounced(message))

    this.pruneInterval = setInterval(() => {
      this.pruneExpiredSessions()
    }, HEARTBEAT_INTERVAL_MS)
  }

  startBroadcasting(getSessionData) {
    this.getSessionData = getSessionData
    this.broadcastSession()

    if (!this.heartbeatInterval) {
      this.heartbeatInterval = setInterval(() => {
        this.broadcastSession()
      }, HEARTBEAT_INTERVAL_MS)
    }
  }

  stopBroadcasting() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval)
      this.heartbeatInterval = null
    }
  }

  close() {
    this.stopBroadcasting()

    if (this.pruneInterval) {
      clearInterval(this.pruneInterval)
      this.pruneInterval = null
    }

    this.hub.close()
  }

  broadcastSession() {
    if (!this.getSessionData) {
      return
    }

    const session = this.getSessionData()

    if (!session) {
      return
    }

    this.hub.broadcast(REGISTRY_CHANNEL, {
      ...session,
      type: 'SESSION_AVAILABLE',
      updatedAt: Date.now()
    })
  }

  onSessionAnnounced(message) {
    if (message.type !== 'SESSION_AVAILABLE') {
      return
    }

    if (!message.sessionId || message.sessionId === this.currentSessionId) {
      return
    }

    this.sessions.set(message.sessionId, {
      displayName: message.displayName || 'Anonymous',
      sessionId: message.sessionId,
      updatedAt: message.updatedAt || Date.now()
    })

    this.pruneExpiredSessions()
    this.emitUpdate()
  }

  pruneExpiredSessions() {
    const expirationThreshold = Date.now() - SESSION_TTL_MS
    let removedSession = false

    this.sessions.forEach((session, sessionId) => {
      if (session.updatedAt < expirationThreshold) {
        this.sessions.delete(sessionId)
        removedSession = true
      }
    })

    if (removedSession) {
      this.emitUpdate()
    }
  }

  emitUpdate() {
    this.emit('updated', Array.from(this.sessions.values()).sort((left, right) => {
      return right.updatedAt - left.updatedAt
    }))
  }
}

export default SessionRegistry
