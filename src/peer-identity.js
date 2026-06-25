import { createPeerId } from './random-id'
import debugLog from './debug-log'

const STORAGE_PREFIX = 'p2p-editor:peerId:'

function storageKey(sessionId) {
  return `${STORAGE_PREFIX}${sessionId}`
}

function safeSessionStorage() {
  // iOS Safari private mode (and some embedded webviews) throw on access.
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch (error) {
    return null
  }
}

// Returns a peer id that stays stable across reloads of the same tab/session,
// so a fresh webpage rejoins as the same peer (superseding its old, stale
// connection) instead of stacking a brand new ghost peer.
export function stablePeerId(sessionId) {
  const key = storageKey(sessionId)
  const storage = safeSessionStorage()

  if (storage) {
    const existing = storage.getItem(key)

    if (existing) {
      debugLog('peer-identity:reused', { sessionId, peerId: existing })
      return existing
    }
  }

  const peerId = createPeerId()

  if (storage) {
    try {
      storage.setItem(key, peerId)
    } catch (error) {
      // Ignore write failures (quota / private mode); fall back to ephemeral id.
    }
  }

  debugLog('peer-identity:created', { sessionId, peerId })
  return peerId
}

const NAME_PREFIX = 'p2p-editor:displayName:'

function nameKey(sessionId) {
  return `${NAME_PREFIX}${sessionId}`
}

// Display name the user picked for this session, so a reload rejoins under the
// same name instead of prompting for it again.
export function storedDisplayName(sessionId) {
  const storage = safeSessionStorage()

  if (!storage) {
    return null
  }

  return storage.getItem(nameKey(sessionId)) || null
}

export function rememberDisplayName(sessionId, displayName) {
  const storage = safeSessionStorage()

  if (!storage || !displayName) {
    return
  }

  try {
    storage.setItem(nameKey(sessionId), displayName)
  } catch (error) {
    // Ignore write failures (quota / private mode).
  }
}

export default stablePeerId
