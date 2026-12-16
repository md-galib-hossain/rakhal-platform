/**
 * Pure helper for the stacked bottom bar (no React Native imports: node --test imports this file).
 * Given the lines React Native laid a label out in (`onTextLayout`), says whether a line break fell INSIDE a word.
 * Used as a last-resort guard: the stacked bar lets labels wrap by whole word at full size, and only falls back to
 * shrinking the label when a single word is wider than its column.
 */

const isSpace = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch);

/** True when any line break (not the end of the text) splits a word. Works whether or not lines keep trailing spaces. */
export function splitsWord(label: string, lines: readonly string[]): boolean {
  let pos = 0;
  for (let i = 0; i < lines.length - 1; i += 1) {
    pos += lines[i]!.length;
    // The break is clean when whitespace sits right before it (kept in the line) or right after it (dropped from it).
    if (!isSpace(label[pos - 1]) && !isSpace(label[pos])) return true;
  }
  return false;
}
