import { EventEmitter } from 'events'
import ace from 'ace-builds'
import 'ace-builds/webpack-resolver'

const AceRange = ace.require('ace/range').Range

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

function selectionRangeFromAceRange(range) {
  if (!range || range.isEmpty()) {
    return null
  }

  return {
    start: {
      row: range.start.row,
      column: range.start.column
    },
    end: {
      row: range.end.row,
      column: range.end.column
    }
  }
}

function selectionMarkerColor(color) {
  const normalizedColor = color.replace('#', '')
  const red = parseInt(normalizedColor.slice(0, 2), 16)
  const green = parseInt(normalizedColor.slice(2, 4), 16)
  const blue = parseInt(normalizedColor.slice(4, 6), 16)

  return `rgba(${red}, ${green}, ${blue}, 0.22)`
}

function markerRange(selectionRange) {
  return new AceRange(
    selectionRange.start.row,
    selectionRange.start.column,
    selectionRange.end.row,
    selectionRange.end.column
  )
}

class RemoteCursorMarker {

  constructor(session, color, selectionClassName) {
    this.session = session
    this.color = color
    this.selectionClassName = selectionClassName
    this.cursor = null
    this.selectionRange = null
    this.label = 'Anonymous'
    this.id = null
    this.selectionId = null
    this.inFront = true
  }

  updatePresence(cursor, selectionRange, label) {
    this.cursor = cursor
    this.selectionRange = selectionRange
    this.label = label || this.label
    this.syncSelectionMarker()
  }

  updateLabel(label) {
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

  syncSelectionMarker() {
    if (this.selectionId !== null) {
      this.session.removeMarker(this.selectionId)
      this.selectionId = null
    }

    if (!this.selectionRange) {
      return
    }

    this.selectionId = this.session.addMarker(
      markerRange(this.selectionRange),
      `remote-selection ${this.selectionClassName}`,
      'text',
      false
    )
  }

  remove() {
    if (this.selectionId !== null) {
      this.session.removeMarker(this.selectionId)
      this.selectionId = null
    }

    if (this.id !== null) {
      this.session.removeMarker(this.id)
      this.id = null
    }
  }
}

class Editor extends EventEmitter {

  constructor() {
    super()
    this.applyingRemoteChange = false
    this.remoteCursorColorIndex = 0
    this.remoteSelectionClassIndex = 0
    this.remoteCursors = new Map()
    this.pendingCursorBroadcast = null

    this.aceEditor = ace.edit("editor")
    this.aceEditor.setTheme("ace/theme/monokai")
    this.aceEditor.session.setMode("ace/mode/javascript")
    this.aceEditor.setReadOnly(false)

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

  applyDeltas(deltas) {
    if (!deltas.length) {
      return
    }

    this.applyingRemoteChange = true
    this.aceEditor.getSession().getDocument().applyDeltas(deltas)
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

  getSelectionRange() {
    return selectionRangeFromAceRange(this.aceEditor.getSelectionRange())
  }

  getPresence() {
    return {
      cursor: this.getCursor(),
      selectionRange: this.getSelectionRange()
    }
  }

  updateRemotePresence(peerId, cursor, selectionRange, displayName) {
    if (!cursor) {
      return
    }

    const marker = this.ensureRemoteCursor(peerId)
    marker.updatePresence(cursor, selectionRange, displayName)
    this.aceEditor.renderer.updateBackMarkers()
    this.aceEditor.renderer.updateFrontMarkers()
  }

  updateRemoteCursorLabel(peerId, displayName) {
    const marker = this.remoteCursors.get(peerId)

    if (!marker) {
      return
    }

    marker.updateLabel(displayName)
    this.aceEditor.renderer.updateFrontMarkers()
  }

  removeRemoteCursor(peerId) {
    const marker = this.remoteCursors.get(peerId)

    if (!marker) {
      return
    }

    marker.remove()
    this.remoteCursors.delete(peerId)
    this.aceEditor.renderer.updateBackMarkers()
    this.aceEditor.renderer.updateFrontMarkers()
  }

  scheduleCursorBroadcast() {
    if (this.pendingCursorBroadcast) {
      return
    }

    this.pendingCursorBroadcast = setTimeout(() => {
      this.pendingCursorBroadcast = null
      this.emit('editor.cursor.updated', this.getPresence())
    }, 30)
  }

  ensureRemoteCursor(peerId) {
    const existingMarker = this.remoteCursors.get(peerId)

    if (existingMarker) {
      return existingMarker
    }

    const color = this.nextRemoteCursorColor()
    const selectionClassName = `remote-selection--${this.remoteSelectionClassIndex}`
    this.remoteSelectionClassIndex += 1

    this.ensureRemoteSelectionStyle(selectionClassName, color)

    const marker = new RemoteCursorMarker(
      this.aceEditor.session,
      color,
      selectionClassName
    )
    marker.id = this.aceEditor.session.addDynamicMarker(marker, true)
    this.remoteCursors.set(peerId, marker)

    return marker
  }

  nextRemoteCursorColor() {
    const color = CURSOR_COLORS[this.remoteCursorColorIndex % CURSOR_COLORS.length]
    this.remoteCursorColorIndex += 1

    return color
  }

  ensureRemoteSelectionStyle(className, color) {
    const styleId = `${className}-style`

    if (document.getElementById(styleId)) {
      return
    }

    const style = document.createElement('style')
    style.id = styleId
    style.textContent = `
      .ace_marker-layer .${className} {
        background: ${selectionMarkerColor(color)};
        border-radius: 2px;
        position: absolute;
      }
    `

    document.head.appendChild(style)
  }
}

export default Editor
