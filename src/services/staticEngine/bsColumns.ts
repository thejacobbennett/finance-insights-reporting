/**
 * The Balance Sheet matrix columns the static engine answers (bs.ts bsMatrix): the As Of balance, the balance at
 * another label, or one less the other. Kept free of engine imports: the matrix query builder uses it to decide
 * whether to tag a query.
 */
const ACT_BS = '[Act (Balance Sheet)]';
const AT = /^CALCULATE\(\[Act \(Balance Sheet\)\], TREATAS\(\{"((?:[^"]|"")*)"\}, DATE_FISCALPERIOD\[YearMonthDefaultAll\]\)\)$/;

/** A numeric balance sheet column: the As Of balance, the balance at another label, or the first less the second. */
export type BsColumn = { at: string | null } | { diff: [string | null, string | null] };
/** The column a matrix measure reference stands for, if the engine knows it (null label: the As Of period). */
export function bsColumn(ref: string): BsColumn | undefined {
  const one = (r: string): string | null | undefined => {
    const t = r.trim();
    if (t === ACT_BS) return null;
    const m = AT.exec(t);
    return m ? m[1].replace(/""/g, '"') : undefined;
  };
  const single = one(ref);
  if (single !== undefined) return { at: single };
  const i = ref.indexOf(' - ');
  if (i < 0) return undefined;
  const a = one(ref.slice(0, i));
  const b = one(ref.slice(i + 3));
  return a === undefined || b === undefined ? undefined : { diff: [a, b] };
}
