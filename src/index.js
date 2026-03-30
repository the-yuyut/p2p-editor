import React from 'react'
import ReactDOM from 'react-dom'
import { Provider } from 'react-redux'
import { createStore, applyMiddleware } from 'redux'
import { composeWithDevTools } from 'redux-devtools-extension'
import rootReducer from './reducers'
import AppComponent from './components/AppComponent'
import sessionIdFromUrl from './session-id-from-url'
import Editor from './editor'
import {initializeSession, selectEditorLanguage, updateAvailableSessions, userConnected, userDisconnected} from './actions'
import notifyPeers from "./middlewares/notifyPeers";
import ReactiveSwarm from "./reactive-swarm";
import SessionRegistry from './session-registry'
import './main.css';

class P2PEditor {

  constructor() {
    this.sessionId = sessionIdFromUrl(window.location.toString())
    this.isFollower = this.sessionId != null
    this.reactiveSwarm = new ReactiveSwarm(this.sessionId)
    this.sessionRegistry = null
    this.editor = new Editor(this.isFollower)
    this.store = null

    this.editor.on('editor.updated', (delta) => {
      this.reactiveSwarm.peers.forEach((peer) => {
        peer.send({
          type: 'EDITOR_UPDATED',
          delta
        })
      })
    })

    this.editor.on('editor.cursor.updated', (presence) => {
      this.broadcastCursorUpdate(presence)
    })

    this.reactiveSwarm.on('ready', (key, myKey) => {

      this.initializeSession(key, myKey)

      this.reactiveSwarm.on('peer_connected', (peer) => {
        this.store.dispatch(userConnected(peer.id))
        peer.subscribe((message) => {
          if (message.type === 'EDITOR_UPDATED') {
            if (this.isFollower) {
              this.editor.applyDelta(message.delta)
            }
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

          if (message.type === 'SESSION_STATE') {
            if (this.isFollower) {
              this.editor.setValue(message.content)
              this.store.dispatch(selectEditorLanguage(message.languageId))
            }
            return
          }

          if (message.type === 'SET_DISPLAY_NAME') {
            this.editor.updateRemoteCursorLabel(peer.id, message.displayName)
          }

          this.store.dispatch(message)
        })

        peer.send({
          type: 'SESSION_STATE',
          content: this.editor.getValue(),
          languageId: this.store.getState().editorLanguageId
        })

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
        applyMiddleware(notifyPeers(
          this.reactiveSwarm.peers,
          this.reactiveSwarm.myLog.key.toString('hex'),
          this.isFollower
        ))
      )
    )

    this.store.dispatch(initializeSession(myKey, key, this.isFollower))
    this.store.dispatch(userConnected(myKey))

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
}

new P2PEditor()
