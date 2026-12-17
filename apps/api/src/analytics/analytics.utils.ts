/** Date range from query params: explicit from/to win, otherwise the last `days` (default 30). */
export function range(q: any) {
  const days = parseInt(q.days || "30");
  const from = q.from ? new Date(q.from) : new Date(Date.now() - days * 864e5);
  const to = q.to ? new Date(q.to) : new Date();
  return { from, to };
}

/** Mean of a numeric list, or null when empty. */
export const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
