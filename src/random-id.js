function createRandomHex(bytes) {
  const values = new Uint8Array(bytes)

  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(values)
  } else {
    for (let index = 0; index < bytes; index += 1) {
      values[index] = Math.floor(Math.random() * 256)
    }
  }

  return Array.from(values)
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')
}

export function createSessionId() {
  return createRandomHex(12)
}

export function createPeerId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }

  return createRandomHex(16)
}
