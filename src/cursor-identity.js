export const CURSOR_COLORS = [
  '#ff005c',
  '#00c2ff',
  '#f7b801',
  '#7bd389',
  '#ff8c42',
  '#b388ff'
]

function normalizeDisplayName(displayName) {
  if (typeof displayName !== 'string') {
    return 'Anonymous'
  }

  const normalized = displayName.trim()
  return normalized === '' ? 'Anonymous' : normalized
}

function hashPeerId(peerId = '') {
  let hash = 0

  for (let index = 0; index < peerId.length; index += 1) {
    hash = ((hash << 5) - hash) + peerId.charCodeAt(index)
    hash |= 0
  }

  return Math.abs(hash)
}

export function cursorColorForPeerId(peerId) {
  return CURSOR_COLORS[hashPeerId(peerId) % CURSOR_COLORS.length]
}

export function shortPeerId(peerId) {
  if (!peerId) {
    return 'unknown'
  }

  const compactPeerId = peerId.replace(/[^a-zA-Z0-9]/g, '')

  if (compactPeerId.length <= 6) {
    return compactPeerId || 'unknown'
  }

  return compactPeerId.slice(-6)
}

export function cursorLabelForPeer(displayName, peerId) {
  return `${normalizeDisplayName(displayName)} (${shortPeerId(peerId)})`
}

export function displayNameForUser(displayName) {
  return normalizeDisplayName(displayName)
}
