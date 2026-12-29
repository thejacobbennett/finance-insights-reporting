/** Financial Summary displays companies as its lowest reporting grain. */
type Row = Record<string, unknown>;
export type SummaryMatrixRow = { path: string[]; row: Row; leaf: boolean };

export const summaryRowKey = (path: string[]) => path.join('\u0001');

/** A single selected segment is the implicit parent of the visible company rows. */
export function singleSummarySegment(segments: unknown): string | null {
  const list = String(segments ?? '').split('|').filter(Boolean);
  return list.length === 1 ? list[0] : null;
}

export function summaryMatrixRows(
  segmentRows: Row[],
  companyRows: Row[],
  singleSegment: string | null,
  expanded: ReadonlySet<string>,
): SummaryMatrixRow[] {
  const label = (r: Row, col: string) => String(r[col] ?? '');
  const ordered = (rows: Row[], col: string) =>
    rows.filter((r) => label(r, col) !== '').sort((a, b) => label(a, col).localeCompare(label(b, col)));
  const companiesUnder = (segment: string): SummaryMatrixRow[] =>
    ordered(companyRows.filter((r) => label(r, 'Business Segment') === segment), 'CompanyNameWithCode')
      .map((row) => ({ path: [segment, label(row, 'CompanyNameWithCode')], row, leaf: true }));

  if (singleSegment !== null) return companiesUnder(singleSegment);
  return ordered(segmentRows, 'Business Segment').flatMap((row) => {
    const segment = label(row, 'Business Segment');
    const path = [segment];
    return [{ path, row, leaf: false }, ...(expanded.has(summaryRowKey(path)) ? companiesUnder(segment) : [])];
  });
}
