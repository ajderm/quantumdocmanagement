/**
 * Where to break a rendered document into pages.
 *
 * Document templates are at least a full 11 inches tall, which is taller than
 * the space between the page margins. Cutting by height alone therefore gave
 * every one-page document a blank second page, and cut longer ones wherever
 * the page ended, even through a line of text. Breaks are planned from what is
 * actually on the page instead.
 */
export interface Span { top: number; bottom: number }

/** For each pixel row, 1 when anything is printed on it. */
export function inkRows(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const rows = new Uint8Array(height);
  for (let y = 0; y < height; y++) {
    const start = y * width * 4;
    for (let x = 0; x < width * 4; x += 4) {
      const i = start + x;
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) {
        rows[y] = 1;
        break;
      }
    }
  }
  return rows;
}

/**
 * @param usable  rows that fit on one page
 * @param keep    blocks that must not be split, such as signatures
 * @param padding blank rows to leave under the last line
 */
export function planPages(rows: Uint8Array, usable: number, keep: Span[] = [], padding = 8): Span[] {
  let last = rows.length - 1;
  while (last >= 0 && !rows[last]) last--;
  if (last < 0) return [{ top: 0, bottom: Math.min(usable, rows.length) }];
  const end = Math.min(rows.length, last + 1 + padding);

  const pages: Span[] = [];
  let top = 0;
  while (top < end && pages.length < 200) {
    let bottom = Math.min(top + usable, end);
    if (bottom < end) {
      const split = keep.find((k) => k.top > top && k.top < bottom && k.bottom > bottom && k.bottom - k.top <= usable);
      if (split) {
        bottom = Math.floor(split.top);
      } else if (rows[bottom] && rows[bottom - 1]) {
        // Back up to the nearest gap between lines, within the last fifth of
        // the page. A solid block that long has no good place to break.
        const limit = bottom - Math.floor(usable / 5);
        let y = bottom;
        while (y > limit && rows[y - 1]) y--;
        if (y > limit) bottom = y;
      }
    }
    pages.push({ top, bottom });
    // The next page does not open with the blank space this one ended on.
    let next = bottom;
    while (next < end && !rows[next]) next++;
    if (next >= end) break;
    top = Math.max(bottom, next - padding);
  }
  return pages;
}

/**
 * How much more than a page a document may hold and still be printed on one.
 * 1 leaves it at full size; never more than `most`.
 */
export function fitScale(rows: Uint8Array, usable: number, most = 1.09, padding = 8): number {
  let last = rows.length - 1;
  while (last >= 0 && !rows[last]) last--;
  const over = (last + 1 + padding) / usable;
  return over > 1 && over <= most ? over : 1;
}

/**
 * Rows to leave off the top so a document just over a page fits on one. The
 * templates carry their own top margin on top of the page's; that blank space
 * goes first, before anything is made smaller. 0 when it would not help.
 */
export function fitOnePage(rows: Uint8Array, usable: number, keepAbove: number): { start: number; fit: number } {
  const overflow = (r: Uint8Array) => planPages(r, usable).length > 1;
  const fit = fitScale(rows, usable);
  if (fit > 1 || !overflow(rows)) return { start: 0, fit };
  const start = Math.max(0, rows.indexOf(1) - keepAbove);
  const trimmed = rows.subarray(start);
  const trimmedFit = fitScale(trimmed, usable, 1.12);
  return trimmedFit > 1 || !overflow(trimmed) ? { start, fit: trimmedFit } : { start: 0, fit: 1 };
}
