import {
  cursorColorForPeerId,
  cursorLabelForPeer,
  displayNameForUser,
  shortPeerId
} from '../src/cursor-identity'

test('it should assign the same cursor color to the same peer id', () => {
  expect(cursorColorForPeerId('peer-1')).toBe(cursorColorForPeerId('peer-1'))
})

test('it should build a cursor label with display name and short peer id', () => {
  expect(cursorLabelForPeer('Taylor', '550e8400-e29b-41d4-a716-446655440000')).toBe('Taylor (440000)')
})

test('it should normalize missing display names', () => {
  expect(displayNameForUser('   ')).toBe('Anonymous')
  expect(cursorLabelForPeer('', '')).toBe('Anonymous (unknown)')
  expect(shortPeerId('a-b')).toBe('ab')
})
