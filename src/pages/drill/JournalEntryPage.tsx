import { Link, useLocation, useNavigate } from 'react-router-dom';

import { Busy, Card, Guard } from '@/components/cfo/ui';
import { JOURNAL_ENTRY_HELP } from '@/components/help/pageDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { ScopeChip } from '@/components/ScopeBar';
import { useVisualTable } from '@/components/visual/registry';
import { useDax } from '@/hooks/useDax';
import { currency, isZeroish, toNumber } from '@/lib/format';
import { drillCurrency, drillTrail, journalEntryQuery, type DocumentKey, type DrillTarget } from '@/services/drill/dax';

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

const COLUMNS = [
  { col: 'AccountingDocumentItem', label: 'Item' },
  { col: 'LedgerGLLineItem', label: 'Ledger line' },
  { col: 'AccountingDocumentTypeName', label: 'Doc type' },
  { col: 'GLAccountGroup', label: 'Account group' },
  { col: 'GLAcctCode', label: 'GL account' },
  { col: 'GLAccountName', label: 'GL account name' },
  { col: 'PostingDate', label: 'Posting date' },
  { col: 'ProfitCenter', label: 'Profit center' },
] as const;

/** Income Statement › Journal Entry Detail: every line of one accounting document (the report's page of that name). */
export function JournalEntryPage() {
  const state = useLocation().state as { key: DocumentKey; from?: DrillTarget } | null;
  return (
    <ReportLayout title="Journal Entry Detail" help={JOURNAL_ENTRY_HELP} requireSelection={false} resettable={false}>
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col gap-3 pr-1">
        {state?.key ? (
          <Entry docKey={state.key} from={state.from} />
        ) : (
          <p className="bg-white rounded-lg border border-line p-6 text-sm text-gray-700">
            Open a document from the <Link to="/pnl" className="underline font-semibold">Income Statement matrix</Link>’s actuals detail.
          </p>
        )}
      </main>
    </ReportLayout>
  );
}

function Entry({ docKey, from }: { docKey: DocumentKey; from?: DrillTarget }) {
  const navigate = useNavigate();
  const lines = useDax(journalEntryQuery(docKey));
  const rows = lines.rows ?? [];
  // One amount column: the currency the matrix showed the clicked amount in.
  const amt = drillCurrency(from?.filters);
  const net = rows.reduce((t, r) => t + (toNumber(r[amt.key]) ?? 0), 0);

  useVisualTable({
    columns: [...COLUMNS.map((c) => c.label), amt.label],
    rows: rows.map((r) => [...COLUMNS.map((c) => (c.col === 'PostingDate' ? text(r[c.col]).slice(0, 10) : text(r[c.col]))), toNumber(r[amt.key])]),
    kind: 'currency',
  });

  return (
    <>
      <header className="bg-white rounded-lg border border-line px-4 py-3 space-y-1.5">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => navigate(-1)} className="text-[12px] font-semibold text-ink underline decoration-dotted underline-offset-2">
            ← Back to the actuals detail
          </button>
          <h2 className="text-[16px] font-bold text-ink">Journal Entry {docKey.document}</h2>
        </div>
        {from && (
          <p className="text-[12.5px] text-gray-700">
            From <b>{drillTrail(from)}</b> <span className="text-muted">· {from.view}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {[docKey.company, `Fiscal year ${docKey.fiscalYear}`, `Ledger ${docKey.ledger}`].map((t) => (
            <ScopeChip key={t} text={t} />
          ))}
        </div>
      </header>

      <Busy value={lines.loading}>
        <Guard states={[lines]}>
          <Card
            title="Journal entry lines"
            note={
              rows.length
                ? `${rows.length} lines · ${isZeroish(net) ? 'balanced (nets to zero)' : `net ${currency(net)} — the entry is not complete in this model`}`
                : undefined
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-[11.5px] tabular-nums">
                <thead className="bg-white">
                  <tr className="text-left text-[10.5px] uppercase tracking-[0.06em] text-muted border-b border-line bg-white">
                    {COLUMNS.map((c) => (
                      <th key={c.col} className="py-1.5 pr-3 font-semibold whitespace-nowrap">
                        {c.label}
                      </th>
                    ))}
                    <th className="py-1.5 pr-3 font-semibold text-right whitespace-nowrap">{amt.label}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-t border-line/70 hover:bg-soft">
                      {COLUMNS.map((c) => (
                        <td key={c.col} className="py-1 pr-3 whitespace-nowrap text-gray-700">
                          {c.col === 'PostingDate' ? text(r[c.col]).slice(0, 10) : text(r[c.col])}
                        </td>
                      ))}
                      <Amount value={r[amt.key]} />
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={COLUMNS.length + 1} className="py-3 text-muted">
                        No lines found for this document.
                      </td>
                    </tr>
                  )}
                </tbody>
                {rows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-ink font-bold">
                      <td colSpan={COLUMNS.length} className="py-1.5 pr-3">
                        Net
                      </td>
                      <Amount value={net} />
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
  return (
    <td className={`py-1 pr-3 text-right whitespace-nowrap ${n !== null && n < 0 && !isZeroish(n) ? 'text-neg' : ''}`}>
      {n === null ? '' : currency(isZeroish(n) ? 0 : n)}
    </td>
  );
}
