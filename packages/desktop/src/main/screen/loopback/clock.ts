export const clockCells = probeClock().stamp(0).length;
export const clockWidth = clockCells * 20;

export function probeClock() {
  return { stamp, read, acceptsAge };

  function acceptsAge(milliseconds: number): boolean {
    return milliseconds >= 0 && milliseconds < 5000;
  }

  function stamp(milliseconds: number): number[] {
    const cells = [1, 0];
    let parity = 0;
    let positions = 0;
    for (let power = 31; power >= 0; power--) {
      const bit = (milliseconds >>> power) & 1;
      cells.push(bit);
      parity ^= bit;
      if (bit === 1) positions ^= power + 1;
    }
    cells.push(parity);
    for (let power = 5; power >= 0; power--) cells.push((positions >>> power) & 1);
    cells.push(1);
    return cells;
  }

  function read(cells: readonly number[]): ((milliseconds: number) => number) | undefined {
    const shown = cells.slice(2, 34).reduce((value, bit) => value * 2 + bit, 0);
    const expected = stamp(shown);
    if (cells.length !== expected.length || expected.some((bit, i) => bit !== cells[i])) return;
    const period = 2 ** 32;
    return (milliseconds) => ((milliseconds % period) - shown + period) % period;
  }
}
