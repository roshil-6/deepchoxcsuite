export interface Cell { x: number; y: number; w: number; h: number }

/** Splits `cols` columns between `k` tiles with no remainder left over. */
function row(k: number, cols: number, x0: number, y: number, h: number, wideFirst: boolean): Cell[] {
  const base = Math.floor(cols / k);
  const extra = cols % k;
  let x = x0;
  return Array.from({ length: k }, (_, i) => {
    const w = base + ((wideFirst ? i < extra : i >= k - extra) ? 1 : 0);
    const cell = { x, y, w, h };
    x += w;
    return cell;
  });
}

/**
 * Places `count` tiles so they cover a full rectangle for any count and column number.
 * It alternates a two-row feature block with plain rows, and stretches the last row to fit.
 */
export function packBento(count: number, cols: number): Cell[] {
  const out: Cell[] = [];
  let left = Math.max(0, Math.floor(count));
  const c = Math.max(1, Math.floor(cols));
  let y = 0;
  let block = 0;
  while (left > 0) {
    const flip = block % 4 === 2;
    if (c < 4) {
      // Phones: a full-width feature, then rows.
      if (block === 0 && (left === 1 || left % c === 1 || c === 1)) {
        out.push({ x: 0, y, w: c, h: c === 1 ? 1 : 2 });
        y += c === 1 ? 1 : 2;
        left--;
      } else {
        const k = Math.min(left, c);
        out.push(...row(k, c, 0, y, 1, true));
        y++;
        left -= k;
      }
    } else {
      const side = c - 2;
      const min = 1 + 2 * Math.ceil(side / 3);
      const max = 1 + 2 * side;
      if (block % 2 === 0 && left >= min) {
        const k = Math.min(left, max);
        const top = Math.ceil((k - 1) / 2);
        out.push({ x: flip ? side : 0, y, w: 2, h: 2 });
        const x0 = flip ? 0 : 2;
        out.push(...row(top, side, x0, y, 1, true), ...row(k - 1 - top, side, x0, y + 1, 1, false));
        y += 2;
        left -= k;
      } else {
        const k = Math.min(left, c);
        const h = k * 3 <= c ? 2 : 1;
        out.push(...row(k, c, 0, y, h, block % 2 === 0));
        y += h;
        left -= k;
      }
    }
    block++;
  }
  return out;
}

export const columnsFor = (width: number): number => Math.min(14, Math.max(2, Math.floor(width / 205)));
/** Fills one feature block, so home rows stay about two tiles tall. */
export const rowLimit = (cols: number): number => (cols < 4 ? 5 : 1 + 2 * (cols - 2));
