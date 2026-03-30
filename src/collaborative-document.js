import { EventEmitter } from 'events'
import * as Y from 'yjs'
import { IndexeddbPersistence } from 'y-indexeddb'

const DEFAULT_LANGUAGE_ID = 'javascript'
const DOCUMENT_STORAGE_PREFIX = 'p2p-editor'

export function positionToIndex(content, position) {
  const lines = content.split('\n')
  let index = 0

  for (let row = 0; row < position.row; row += 1) {
    index += (lines[row] || '').length + 1
  }

  return index + position.column
}

export function indexToPosition(content, index) {
  let row = 0
  let column = 0

  for (let currentIndex = 0; currentIndex < index; currentIndex += 1) {
    if (content[currentIndex] === '\n') {
      row += 1
      column = 0
      continue
    }

    column += 1
  }

  return { row, column }
}

function textFromLines(lines) {
  return lines.join('\n')
}

function uint8ArrayToBase64(value) {
  let binary = ''
  const chunkSize = 0x8000

  for (let index = 0; index < value.length; index += chunkSize) {
    binary += String.fromCharCode.apply(null, value.subarray(index, index + chunkSize))
  }

  return btoa(binary)
}

function base64ToUint8Array(value) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

function aceDeltasFromYDelta(delta, initialContent) {
  let index = 0
  let content = initialContent
  const aceDeltas = []

  delta.forEach((entry) => {
    if (entry.retain) {
      index += entry.retain
    }

    if (entry.insert) {
      const insertedText = entry.insert
      const nextContent = `${content.slice(0, index)}${insertedText}${content.slice(index)}`
      const start = indexToPosition(content, index)
      const end = indexToPosition(nextContent, index + insertedText.length)

      aceDeltas.push({
        action: 'insert',
        start,
        end,
        lines: insertedText.split('\n')
      })

      content = nextContent
      index += insertedText.length
    }

    if (entry.delete) {
      const deletedText = content.slice(index, index + entry.delete)
      const end = indexToPosition(content, index + entry.delete)

      aceDeltas.push({
        action: 'remove',
        start: indexToPosition(content, index),
        end,
        lines: deletedText.split('\n')
      })

      content = `${content.slice(0, index)}${content.slice(index + entry.delete)}`
    }
  })

  return aceDeltas
}

class CollaborativeDocument extends EventEmitter {
  constructor(sessionId) {
    super()
    this.editor = null
    this.editorOrigin = { name: 'editor' }
    this.metadataOrigin = { name: 'metadata' }
    this.doc = new Y.Doc()
    this.text = this.doc.getText('content')
    this.metadata = this.doc.getMap('metadata')
    this.persistence = null
    this.isReady = false

    this.doc.on('update', (update, origin) => {
      this.emit('document.updated', uint8ArrayToBase64(update), origin)
    })

    this.text.observe((event) => {
      this.onTextUpdated(event)
    })

    this.metadata.observe((event) => {
      this.onMetadataUpdated(event)
    })

    this.ensureDefaultLanguage()

    if (typeof indexedDB === 'undefined') {
      this.markAsReady()
      return
    }

    this.persistence = new IndexeddbPersistence(
      `${DOCUMENT_STORAGE_PREFIX}:${sessionId}`,
      this.doc
    )

    this.persistence.once('synced', () => {
      this.markAsReady()
    })
  }

  connectEditor(editor) {
    this.editor = editor
    this.editor.setValue(this.text.toString())

    editor.on('editor.updated', (delta) => {
      this.applyEditorDelta(delta)
    })
  }

  destroy() {
    if (this.persistence && this.persistence.destroy) {
      this.persistence.destroy()
    }

    this.doc.destroy()
  }

  markAsReady() {
    if (this.isReady) {
      return
    }

    this.isReady = true
    this.emit('ready')
    this.emit('language.changed', this.getLanguageId())
  }

  ensureDefaultLanguage() {
    if (this.metadata.has('languageId')) {
      return
    }

    this.doc.transact(() => {
      if (!this.metadata.has('languageId')) {
        this.metadata.set('languageId', DEFAULT_LANGUAGE_ID)
      }
    }, this.metadataOrigin)
  }

  onTextUpdated(event) {
    if (!this.editor || event.transaction.origin === this.editorOrigin) {
      return
    }

    const aceDeltas = aceDeltasFromYDelta(event.delta, this.editor.getValue())
    this.editor.applyDeltas(aceDeltas)
  }

  onMetadataUpdated(event) {
    if (!event.keysChanged.has('languageId')) {
      return
    }

    this.emit('language.changed', this.getLanguageId(), event.transaction.origin)
  }

  applyEditorDelta(delta) {
    const currentContent = this.text.toString()
    const startIndex = positionToIndex(currentContent, delta.start)

    this.doc.transact(() => {
      if (delta.action === 'insert') {
        this.text.insert(startIndex, textFromLines(delta.lines))
        return
      }

      if (delta.action === 'remove') {
        const endIndex = positionToIndex(currentContent, delta.end)
        this.text.delete(startIndex, endIndex - startIndex)
      }
    }, this.editorOrigin)
  }

  applySerializedUpdate(update) {
    Y.applyUpdate(this.doc, base64ToUint8Array(update), this)
  }

  encodeStateAsUpdate() {
    return uint8ArrayToBase64(Y.encodeStateAsUpdate(this.doc))
  }

  setLanguageId(languageId) {
    if (this.metadata.get('languageId') === languageId) {
      return
    }

    this.doc.transact(() => {
      this.metadata.set('languageId', languageId)
    }, this.metadataOrigin)
  }

  getLanguageId() {
    return this.metadata.get('languageId') || DEFAULT_LANGUAGE_ID
  }
}

export default CollaborativeDocument
