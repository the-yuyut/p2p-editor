import debugLog from './debug-log'

const AUTO_SIGNALHUB_URL = 'auto'
const SIGNALHUB_PORT = '3618'

function signalhubUrl() {
  const configuredUrl = process.env.SIGNALHUB_URL

  if (configuredUrl && configuredUrl !== AUTO_SIGNALHUB_URL) {
    debugLog('signalhub:url:configured', { configuredUrl })
    return configuredUrl
  }

  const derivedUrl = `${window.location.protocol}//${window.location.hostname}:${SIGNALHUB_PORT}`

  debugLog('signalhub:url:derived', {
    configuredUrl,
    derivedUrl,
    pageHost: window.location.host,
    pageHref: window.location.href
  })

  return derivedUrl
}

export default signalhubUrl
