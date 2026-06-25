import { positionToIndex, indexToPosition } from '../src/text-position'

const MULTILINE = 'hello\nworld\nfoo'

test('positionToIndex maps row/column to a character index', () => {
    expect(positionToIndex(MULTILINE, { row: 0, column: 0 })).toBe(0);
    expect(positionToIndex(MULTILINE, { row: 0, column: 5 })).toBe(5);
    // start of second line is after 'hello' (5) + newline (1)
    expect(positionToIndex(MULTILINE, { row: 1, column: 0 })).toBe(6);
    expect(positionToIndex(MULTILINE, { row: 2, column: 3 })).toBe(15);
});

test('indexToPosition maps a character index to row/column', () => {
    expect(indexToPosition(MULTILINE, 0)).toEqual({ row: 0, column: 0 });
    expect(indexToPosition(MULTILINE, 5)).toEqual({ row: 0, column: 5 });
    expect(indexToPosition(MULTILINE, 6)).toEqual({ row: 1, column: 0 });
    expect(indexToPosition(MULTILINE, 15)).toEqual({ row: 2, column: 3 });
});

test('positionToIndex and indexToPosition are inverse functions (round trip)', () => {
    for (let index = 0; index <= MULTILINE.length; index += 1) {
        const position = indexToPosition(MULTILINE, index);
        expect(positionToIndex(MULTILINE, position)).toBe(index);
    }
});

test('it handles an empty document', () => {
    expect(positionToIndex('', { row: 0, column: 0 })).toBe(0);
    expect(indexToPosition('', 0)).toEqual({ row: 0, column: 0 });
});
