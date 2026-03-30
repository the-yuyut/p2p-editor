import { EventEmitter } from 'events'
import ace from 'ace-builds'
import 'ace-builds/webpack-resolver'

const CURSOR_COLORS = [
  '#ff005c',
  '#00c2ff',
  '#f7b801',
  '#7bd389',
  '#ff8c42',
  '#b388ff'
]

function escapeCssContent(text) {
  return `"${text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')}"`
}

class RemoteCursorMarker {

  constructor(color) {
    this.color = color
    this.cursor = null
    this.label = 'Anonymous'
    this.id = null
    this.inFront = true
  }

  updateCursor(cursor, label) {
    this.cursor = cursor
    this.label = label || this.label
  }

  update(html, markerLayer, session, config) {
    if (!this.cursor) {
      return
    }

    const screenPosition = session.documentToScreenPosition(this.cursor.row, this.cursor.column)
    const top = markerLayer.$getTop(screenPosition.row, config)
    const left = markerLayer.$padding + (screenPosition.column * config.characterWidth)

    markerLayer.elt(
      'remote-cursor',
      `top:${top}px;left:${left}px;height:${config.lineHeight}px;background:${this.color};--remote-cursor-label:${escapeCssContent(this.label)};`
    )
  }
}

class Editor extends EventEmitter {

  constructor(readonly) {
    super()
    this.applyingRemoteChange = false
    this.remoteCursorColorIndex = 0
    this.remoteCursors = new Map()
    this.pendingCursorBroadcast = null

    this.aceEditor = ace.edit("editor")
    this.aceEditor.setTheme("ace/theme/monokai")
    this.aceEditor.session.setMode("ace/mode/javascript")
    this.aceEditor.setReadOnly(readonly)

    this.aceEditor.on('change', (delta) => {
      if (!this.applyingRemoteChange) {
        this.emit('editor.updated', delta)
      }
    })

    this.aceEditor.selection.on('changeCursor', () => {
      this.scheduleCursorBroadcast()
    })

    this.aceEditor.selection.on('changeSelection', () => {
      this.scheduleCursorBroadcast()
    })
  }

  applyDelta(delta) {
    this.applyingRemoteChange = true
    this.aceEditor.getSession().getDocument().applyDeltas([delta])
    this.aceEditor.gotoLine(delta.end.row + 1, delta.end.column, true)
    this.applyingRemoteChange = false
  }

  setValue(value) {
    this.applyingRemoteChange = true
    this.aceEditor.setValue(value, -1)
    this.applyingRemoteChange = false
  }

  getValue() {
    return this.aceEditor.getValue()
  }

  getCursor() {
    const cursor = this.aceEditor.getCursorPosition()

    return {
      row: cursor.row,
      column: cursor.column
    }
  }

  updateRemoteCursor(peerId, cursor, displayName) {
    if (!cursor) {
      return
    }

    const marker = this.ensureRemoteCursor(peerId)
    marker.updateCursor(cursor, displayName)
    this.aceEditor.renderer.updateFrontMarkers()
  }

  updateRemoteCursorLabel(peerId, displayName) {
    const marker = this.remoteCursors.get(peerId)

    if (!marker) {
      return
    }

    marker.updateCursor(marker.cursor, displayName)
    this.aceEditor.renderer.updateFrontMarkers()
  }

  removeRemoteCursor(peerId) {
    const marker = this.remoteCursors.get(peerId)

    if (!marker) {
      return
    }

    this.aceEditor.session.removeMarker(marker.id)
    this.remoteCursors.delete(peerId)
    this.aceEditor.renderer.updateFrontMarkers()
  }

  scheduleCursorBroadcast() {
    if (this.pendingCursorBroadcast) {
      return
    }

    this.pendingCursorBroadcast = setTimeout(() => {
      this.pendingCursorBroadcast = null
      this.emit('editor.cursor.updated', this.getCursor())
    }, 30)
  }

  ensureRemoteCursor(peerId) {
    const existingMarker = this.remoteCursors.get(peerId)

    if (existingMarker) {
      return existingMarker
    }

    const marker = new RemoteCursorMarker(this.nextRemoteCursorColor())
    marker.id = this.aceEditor.session.addDynamicMarker(marker, true)
    this.remoteCursors.set(peerId, marker)

    return marker
  }

  nextRemoteCursorColor() {
    const color = CURSOR_COLORS[this.remoteCursorColorIndex % CURSOR_COLORS.length]
    this.remoteCursorColorIndex += 1

    return color
  }
}

export default Editor
