import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { Busy, Card, Guard } from '@/components/cfo/ui';
import { ACTUALS_DETAIL_HELP } from '@/components/help/pageDefinitions';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { ReportLayout } from '@/components/ReportLayout';
import { ScopeChip } from '@/components/ScopeBar';
import { useVisualTable } from '@/components/visual/registry';
import { useDax } from '@/hooks/useDax';
import { currency, toNumber } from '@/lib/format';
import { unquoteRef } from '@/services/financials/dax';
import {
  DOC_COLUMNS,
  DOC_LIMIT,
  displayedValuesQuery,
  documentsQuery,
  drillHeaderQuery,
  drillTrail,
  pickValue,
  type DocumentKey,
  type DrillTarget,
} from '@/services/drill/dax';

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const date = (v: unknown) => text(v).slice(0, 10);

/**
 * Income Statement › Actuals Detail: the accounting documents behind one
 * P&L Matrix amount (the report's "Actuals Detail Drill Through" page).
 * Reached only by clicking a matrix cell; the cell's context arrives in the
 * router state.
 */
export function ActualsDetailPage() {
  const target = useLocation().state as DrillTarget | null;
  return (
    <ReportLayout title="Actuals Detail" help={ACTUALS_DETAIL_HELP} requireSelection={false} resettable={false}>
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        {target ? (
          <Detail target={target} />
        ) : (
          <p className="bg-white rounded-lg border border-line p-6 text-sm text-gray-700">
            Open the <Link to="/pnl" className="underline font-semibold">Income Statement matrix</Link> and click an amount to see the accounting
            documents behind it.
          </p>
        )}
      </main>
    </ReportLayout>
  );
}

function Detail({ target }: { target: DrillTarget }) {
  const navigate = useNavigate();
  const params = useDax(displayedValuesQuery(target.view));
  // One amount: the clicked column's (or the actuals for its window, when it was a plan, budget or variance column).
  const pick = useMemo(
    () => (params.rows ? pickValue(target.measure, params.rows.map((r) => ({ label: text(r.label).trim(), ref: unquoteRef(text(r.fields)) }))) : null),
    [params.rows, target.measure]
  );
  const values = pick ? [pick.value] : null;
  const docs = useDax(values ? documentsQuery(target, values) : null);
  const header = useDax(drillHeaderQuery(target));
  const h = header.rows?.[0];

  const [search, setSearch] = useState('');
  const rows = useMemo(() => {
    const all = [...(docs.rows ?? [])].sort(
      (a, b) => date(b.PostingDate).localeCompare(date(a.PostingDate)) || text(a.AccountingDocument).localeCompare(text(b.AccountingDocument))
    );
    const q = search.trim().toLowerCase();
    return q ? all.filter((r) => DOC_COLUMNS.some((c) => text(r[c.col]).toLowerCase().includes(q))) : all;
  }, [docs.rows, search]);
  const totals = (values ?? []).map((_, i) => rows.reduce((t, r) => t + (toNumber(r[`m${i}`]) ?? 0), 0));

  useVisualTable(
    values && {
      columns: [...DOC_COLUMNS.map((c) => c.label), '# of items', ...values.map((v) => v.label)],
      rows: rows.map((r) => [...DOC_COLUMNS.map((c) => (c.col === 'PostingDate' ? date(r[c.col]) : text(r[c.col]))), toNumber(r.items), ...values.map((_, i) => toNumber(r[`m${i}`]))]),
      kind: 'currency',
    }
  );

  const open = (r: Record<string, unknown>) => {
    const key: DocumentKey = {
      document: text(r.AccountingDocument),
      ledger: text(r.SourceLedger),
      company: text(r.CompanyNameWithCode),
      fiscalYear: text(r.FiscalYear),
    };
    navigate('/pnl/detail/je', { state: { key, from: target } });
  };

  const chips = [h?.company, h?.pc, h?.period, h?.currency, h?.ledger, h?.variant].filter((t) => t !== null && t !== undefined && t !== '').map(String);

  return (
    <>
      <header className="bg-white rounded-lg border border-line px-4 py-3 space-y-1.5">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => navigate(-1)} className="text-[12px] font-semibold text-ink underline decoration-dotted underline-offset-2">
            ← Back to the matrix
          </button>
          <h2 className="text-[16px] font-bold text-ink">Income Statement Detail — Actuals</h2>
          {header.loading && <LoadingIndicator label="" />}
        </div>
        <p className="text-[12.5px] text-gray-700">
          <b>{drillTrail(target)}</b> <span className="text-muted">· {target.view}</span>
          {pick && <span className="text-muted"> · {pick.value.label}</span>}
        </p>
        {pick?.standIn && (
          <p className="text-[11.5px] text-[#8A5A00]">
            “{pick.standIn}” has no accounting documents of its own; these are the actuals behind it ({pick.value.label}).
          </p>
        )}
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {chips.map((t) => (
            <ScopeChip key={t} text={t} />
          ))}
        </div>
      </header>

      <Busy value={docs.loading || params.loading}>
        <Guard states={[params, docs]}>
          <Card
            title="Accounting documents"
            note={
              docs.rows
                ? `${rows.length.toLocaleString()} of ${docs.rows.length.toLocaleString()} rows${docs.rows.length >= DOC_LIMIT ? ` (the ${DOC_LIMIT.toLocaleString()} largest)` : ''} · click a document for its journal entry`
                : undefined
            }
          >
            <div className="mb-2 flex items-center gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search documents, accounts, companies…"
                aria-label="Search documents"
                className="h-7 w-72 rounded-md border border-line bg-white px-2 text-[11.5px] placeholder:text-muted"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11.5px] tabular-nums">
                <thead className="bg-white">
                  <tr className="text-left text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line bg-white">
                    {DOC_COLUMNS.map((c) => (
                      <th key={c.col} className="py-1.5 pr-3 font-semibold whitespace-nowrap">
                        {c.label}
                      </th>
                    ))}
                    <th className="py-1.5 pr-3 font-semibold text-right whitespace-nowrap"># of items</th>
                    {(values ?? []).map((v) => (
                      <th key={v.label} className="py-1.5 pr-3 font-semibold text-right whitespace-nowrap">
                        {v.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-t border-line/70 hover:bg-soft">
                      {DOC_COLUMNS.map((c) =>
                        c.col === 'AccountingDocument' ? (
                          <td key={c.col} className="py-1 pr-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => open(r)}
                              title="Open the journal entry"
                              className="font-semibold text-ink underline decoration-dotted underline-offset-2 hover:decoration-solid"
                            >
                              {text(r[c.col])}
                            </button>
                          </td>
                        ) : (
                          <td key={c.col} className="py-1 pr-3 whitespace-nowrap text-gray-700">
                            {c.col === 'PostingDate' ? date(r[c.col]) : text(r[c.col])}
                          </td>
                        )
                      )}
                      <td className="py-1 pr-3 text-right">{text(r.items)}</td>
                      {(values ?? []).map((v, j) => (
                        <Amount key={v.label} value={r[`m${j}`]} />
                      ))}
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={DOC_COLUMNS.length + 1 + (values?.length ?? 0)} className="py-3 text-muted">
                        {docs.rows?.length ? 'No documents match the search.' : 'No postings behind this amount.'}
                      </td>
                    </tr>
                  )}
                </tbody>
                {rows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-ink font-bold">
                      <td colSpan={DOC_COLUMNS.length + 1} className="py-1.5 pr-3">
                        Total
                      </td>
                      {totals.map((t, j) => (
                        <Amount key={j} value={t} />
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </Card>
        </Guard>
      </Busy>
    </>
  );
}

function Amount({ value }: { value: unknown }) {
  const n = toNumber(value);
  return <td className={`py-1 pr-3 text-right whitespace-nowrap ${n !== null && n < 0 ? 'text-neg' : ''}`}>{n === null ? '' : currency(n)}</td>;
}
