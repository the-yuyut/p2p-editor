import React from 'react'
import ReactDOM from 'react-dom'
import { Provider } from 'react-redux'
import { createStore, applyMiddleware } from 'redux'
import { composeWithDevTools } from 'redux-devtools-extension'
import rootReducer from './reducers'
import AppComponent from './components/AppComponent'
import sessionIdFromUrl from './session-id-from-url'
import Editor from './editor'
import {initializeSession, selectEditorLanguage, setDisplayName, startSession, updateAvailableSessions, userConnected, userDisconnected} from './actions'
import { storedDisplayName } from './peer-identity'
import notifyPeers from "./middlewares/notifyPeers";
import syncSharedMetadata from './middlewares/syncSharedMetadata'
import ReactiveSwarm from "./reactive-swarm";
import SessionRegistry from './session-registry'
import CollaborativeDocument from './collaborative-document'
import { createSessionId } from './random-id'
import debugLog from './debug-log'
import './main.css';

class P2PEditor {

  constructor() {
    const existingSessionId = sessionIdFromUrl(window.location.toString())

    this.sessionId = existingSessionId || createSessionId()
    this.isFollower = existingSessionId != null
    this.sharedDocument = new CollaborativeDocument(this.sessionId)
    this.reactiveSwarm = new ReactiveSwarm(this.sessionId)
    this.sessionRegistry = null
    this.editor = new Editor()
    this.store = null

    this.sharedDocument.connectEditor(this.editor)

    this.editor.on('editor.cursor.updated', (presence) => {
      this.broadcastCursorUpdate(presence)
    })

    this.sharedDocument.on('document.updated', (update) => {
      if (!this.sharedDocument.isReady) {
        return
      }

      this.reactiveSwarm.peers.forEach((peer) => {
        peer.send({
          type: 'DOCUMENT_SYNC',
          update
        })
      })
    })

    this.sharedDocument.on('language.changed', (languageId) => {
      if (!this.store || this.store.getState().editorLanguageId === languageId) {
        return
      }

      this.store.dispatch(selectEditorLanguage(languageId))
    })

    this.sharedDocument.on('ready', () => {
      if (this.store && this.store.getState().editorLanguageId !== this.sharedDocument.getLanguageId()) {
        this.store.dispatch(selectEditorLanguage(this.sharedDocument.getLanguageId()))
      }

      this.reactiveSwarm.peers.forEach((peer) => {
        this.sendDocumentSync(peer)
      })
    })

    this.reactiveSwarm.on('ready', (key, myKey) => {

      this.initializeSession(key, myKey)

      this.reactiveSwarm.on('peer_connected', (peer) => {
        this.store.dispatch(userConnected(peer.id))
        peer.subscribe((message) => {
          // Match by peer id only. The same remote peer can be registered by
          // multiple transports (webrtc-swarm, signalhub relay, browser
          // channel) under the same id; PeerSet keeps a single connection per
          // id, so checking connection identity here wrongly drops live
          // messages arriving over a superseded-but-still-open connection.
          // Yjs updates are idempotent and cursor updates are safe to re-apply,
          // so duplicate delivery across transports is harmless.
          if (!this.reactiveSwarm.peers.has(peer.id)) {
            debugLog('peer:message:ignored-stale', {
              remotePeerId: peer.id,
              messageType: message.type
            })
            return
          }

          if (message.type === 'CURSOR_UPDATED') {
            this.editor.updateRemotePresence(
              peer.id,
              message.cursor,
              message.selectionRange,
              message.displayName
            )
            return
          }

          if (message.type === 'DOCUMENT_SYNC') {
            this.sharedDocument.applySerializedUpdate(message.update)
            return
          }

          if (message.type === 'SET_DISPLAY_NAME') {
            this.editor.updateRemoteCursorLabel(peer.id, message.displayName)
          }

          this.store.dispatch(message)
        })

        this.sendDocumentSync(peer)
        this.sendDisplayNameUpdate(peer)
        this.sendCursorUpdate(peer)
      })

      this.reactiveSwarm.on('peer_disconnected', (peer, peerId) => {
        this.editor.removeRemoteCursor(peerId)
        this.store.dispatch(userDisconnected(peerId));
      })

    })
  }

  initializeSession(key, myKey) {
    this.sessionId = key;

    if (!this.isFollower) {
      this.addSessionIdToUrl()
    }

    this.store = createStore(
      rootReducer,
      {users: []},
      composeWithDevTools(
        applyMiddleware(
          notifyPeers(
            this.reactiveSwarm.peers,
            myKey
          ),
          syncSharedMetadata(this.sharedDocument)
        )
      )
    )

    this.store.dispatch(initializeSession(myKey, key, this.isFollower))
    this.store.dispatch(userConnected(myKey))

    const rememberedDisplayName = storedDisplayName(key)

    if (rememberedDisplayName) {
      // A fresh webpage with a remembered name rejoins straight away as the
      // same peer, skipping the home page name prompt.
      debugLog('session:auto-rejoin', { sessionId: key, peerId: myKey, displayName: rememberedDisplayName })
      this.store.dispatch(startSession())
      this.store.dispatch(setDisplayName(myKey, rememberedDisplayName))
    }

    if (this.store.getState().editorLanguageId !== this.sharedDocument.getLanguageId()) {
      this.store.dispatch(selectEditorLanguage(this.sharedDocument.getLanguageId()))
    }

    this.sessionRegistry = new SessionRegistry(this.sessionId)
    this.sessionRegistry.on('updated', (sessions) => {
      this.store.dispatch(updateAvailableSessions(sessions))
    })

    this.store.subscribe(() => {
      this.syncSessionRegistry()
    })

    this.syncSessionRegistry()

    ReactDOM.render(
      <Provider store={this.store}>
        <AppComponent sessionId={this.sessionId} isFollower={this.isFollower} />
      </Provider>,
      document.getElementById('app')
    )
  }

  addSessionIdToUrl() {
    window.history.pushState(null, null, this.sessionId)
  }

  syncSessionRegistry() {
    if (!this.sessionRegistry || !this.store) {
      return
    }

    const state = this.store.getState()

    if (state.isFollower || !state.isSessionStarted) {
      this.sessionRegistry.stopBroadcasting()
      return
    }

    this.sessionRegistry.startBroadcasting(() => ({
      displayName: this.currentUserDisplayName(state),
      sessionId: this.sessionId
    }))
  }

  currentUserDisplayName(state) {
    const currentUser = state.users.find((user) => user.id === state.userId)
    return currentUser ? currentUser.displayName : 'Anonymous'
  }

  broadcastCursorUpdate(presence) {
    this.reactiveSwarm.peers.forEach((peer) => {
      this.sendCursorUpdate(peer, presence)
    })
  }

  sendCursorUpdate(peer, presence = this.editor.getPresence()) {
    if (!this.store) {
      return
    }

    peer.send({
      type: 'CURSOR_UPDATED',
      cursor: presence.cursor,
      selectionRange: presence.selectionRange,
      displayName: this.currentUserDisplayName(this.store.getState())
    })
  }

  sendDisplayNameUpdate(peer) {
    if (!this.store) {
      return
    }

    peer.send({
      type: 'SET_DISPLAY_NAME',
      userId: this.store.getState().userId,
      displayName: this.currentUserDisplayName(this.store.getState())
    })
  }

  sendDocumentSync(peer) {
    if (!this.sharedDocument.isReady) {
      return
    }

    peer.send({
      type: 'DOCUMENT_SYNC',
      update: this.sharedDocument.encodeStateAsUpdate()
    })
  }
}

const app = new P2PEditor()

// Opt-in debug handle for performance harnesses (e.g. FES-TC05 UI non-blocking).
// Lets tooling reach the live editor wrapper and shared document without a
// second browser. Off by default; enable with:
//   localStorage.setItem('p2pPerf', '1'); location.reload()
if (typeof window !== 'undefined' &&
    window.localStorage &&
    window.localStorage.getItem('p2pPerf') === '1') {
  window.__p2pEditor = app
}
