import { useMemo } from 'react';

import { useDax } from '@/hooks/useDax';

/**
 * The signed-in person's access in the ECC Financials Model, from its Security_Master table (one row per person
 * and company, built from the ESS, SEG and ISL security documents and the Summit Ridge PBI Security Document). The model's
 * row-level security already limits that table to the person's own rows, so the query reads only theirs.
 *
 * SecurityLevel: "Summit Ridge" = the whole business; "Segment" = every company of that BusinessSegment; "Company" = only
 * the listed companies. (Their company, group and segment lists come from DIM_COMPANY, which the same security limits.)
 */
const SECURITY_Q = 'EVALUATE SUMMARIZECOLUMNS(Security_Master[SecurityLevel], Security_Master[BusinessSegment])';

export interface RlsAccess {
  /** The answer is in (until then, nothing is greyed out). */
  known: boolean;
  /** Summit Ridge-level: the whole business. */
  full: boolean;
  /** Segments the person sees in full (Segment-level rows; every segment when full). */
  segments: Set<string>;
}

/** Whole-business and segment access for the signed-in person (or the person being viewed as). */
export function rlsAccessOf(rows: Record<string, unknown>[] | undefined): RlsAccess {
  if (!rows) return { known: false, full: false, segments: new Set() };
  const levels = rows.map((r) => ({ level: String(r.SecurityLevel ?? ''), segment: String(r.BusinessSegment ?? '') }));
  return {
    known: true,
    full: levels.some((r) => r.level === 'Summit Ridge'),
    segments: new Set(levels.filter((r) => r.level === 'Segment' && r.segment).map((r) => r.segment)),
  };
}

export function useRlsAccess(): RlsAccess & { error?: Error } {
  const q = useDax(SECURITY_Q);
  return useMemo(() => ({ ...rlsAccessOf(q.rows), error: q.error }), [q.rows, q.error]);
}
