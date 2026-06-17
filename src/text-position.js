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
