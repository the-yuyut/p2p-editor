import crypto from 'crypto'

// The session id is a high-entropy secret carried in the share URL. It is the
// only thing collaborators have in common and the signalhub must never learn it
// in the clear, otherwise the relay would no longer be zero-knowledge.
const KEY_INFO = 'p2p-editor/relay/key/v1'
const TOPIC_INFO = 'p2p-editor/relay/topic/v1'
const IV_BYTES = 12

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest()
}

// 256-bit symmetric key for AES-GCM, derived from the session secret. Peers can
// compute it because they all hold the session id; the relay cannot, because it
// only ever sees the one-way topic below.
export function deriveRelayKey(sessionId) {
  return sha256(`${sessionId}:${KEY_INFO}`)
}

// Public routing token handed to the signalhub instead of the raw session id.
// It is a one-way hash, so the relay can route messages without being able to
// recover the secret (and therefore without being able to derive the key).
export function deriveRelayTopic(sessionId) {
  return sha256(`${sessionId}:${TOPIC_INFO}`).toString('hex')
}

export function encryptPayload(key, payload) {
  const iv = crypto.randomBytes(IV_BYTES)
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8')
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])

  return {
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64')
  }
}

export function decryptPayload(key, envelope) {
  const iv = Buffer.from(envelope.iv, 'base64')
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'))
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()])

  return JSON.parse(plaintext.toString('utf8'))
}
