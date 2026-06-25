/* eslint-disable no-console */

const DEBUG_PREFIX = '[p2p-editor]'

export function enableWebrtcDebugLog() {
  if (typeof localStorage === 'undefined') {
    return
  }

  const debugNamespaces = 'simple-peer,webrtc-swarm'

  if (localStorage.debug === debugNamespaces) {
    return
  }

  localStorage.debug = debugNamespaces
  debugLog('debug:enabled', { debugNamespaces })
}

function debugLog(message, data = {}) {
  if (typeof console === 'undefined') {
    return
  }

  console.log(DEBUG_PREFIX, message, data)
}

export default debugLog
