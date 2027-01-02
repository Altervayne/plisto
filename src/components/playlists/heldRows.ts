/** The windowed row indexes plus the held ones, ascending and without repeats. A negative index is no row. */
export function withHeldRows(rows: number[], held: number[]): number[] {
  const extra = held.filter((index) => index >= 0 && !rows.includes(index));
  if (extra.length === 0) return rows;
  return [...new Set([...rows, ...extra])].sort((a, b) => a - b);
}
