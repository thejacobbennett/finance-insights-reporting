import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { AuthPage } from '@/components/AuthPage';
import { useAuth } from '@/hooks/AuthContext';
import { InsightsProvider } from '@/hooks/InsightsContext';
import { PlanningProvider } from '@/hooks/PlanningContext';
import { appVariant, routeEnabled } from '@/profile';
import { STATIC_AUTH } from '@/services/staticData';
import { ReportProvider } from '@/hooks/ReportContext';
import { ExpenseAnalysisPage } from '@/pages/ExpenseAnalysisPage';
import { DocsPage } from '@/pages/DocsPage';
import { ActualsDetailPage } from '@/pages/drill/ActualsDetailPage';
import { JournalEntryPage } from '@/pages/drill/JournalEntryPage';
import { FinancialAnalyzerPage } from '@/pages/summary/FinancialAnalyzerPage';
import { FinancialSummaryPage } from '@/pages/summary/FinancialSummaryPage';
import { HomePage } from '@/pages/HomePage';
import { PnlAnalysisPage } from '@/pages/PnlAnalysisPage';
import { UnitEconomicsPage } from '@/pages/UnitEconomicsPage';
import { CloseStatusPage } from '@/pages/CloseStatusPage';
import { ExplorePage } from '@/pages/explore/ExplorePage';
import { BsAnalysisPage } from '@/pages/cfo/BsAnalysisPage';
import { CfAnalysisPage } from '@/pages/cfo/CfAnalysisPage';
import { CashFlowMatrixPage } from '@/pages/CashFlowMatrixPage';
import { ParetoPage } from '@/pages/ParetoPage';
import { CfoInsightsPage } from '@/pages/cfo/CfoInsightsPage';
import { CfoSummaryPage } from '@/pages/cfo/CfoSummaryPage';
import { PeriodAnalysisPage } from '@/pages/cfo/PeriodAnalysisPage';
import { BuilderPage } from '@/pages/planning/BuilderPage';
import { GuidePage } from '@/pages/planning/GuidePage';
import { SubmittedPage } from '@/pages/planning/SubmittedPage';
import { ContributePage } from '@/pages/planning/ContributePage';
import { CyclesPage } from '@/pages/planning/CyclesPage';
import { DriversPage } from '@/pages/planning/DriversPage';
import { ConsolidatedPage } from '@/pages/planning/ConsolidatedPage';
import { DepreciationPage } from '@/pages/planning/DepreciationPage';
import { OpexPage } from '@/pages/planning/OpexPage';
import { BudgetLinesPage, OpexSubmissionsPage } from '@/pages/planning/BudgetLinesPage';
import { SalesProjectionsPage } from '@/pages/planning/SalesProjectionsPage';
import { RegionsPage } from '@/pages/planning/RegionsPage';
import { SapExportPage } from '@/pages/planning/StepPages';
import { WorkflowHomePage } from '@/pages/planning/WorkflowHomePage';
import { ScorecardPage } from '@/pages/ScorecardPage';
import { StatementPage } from '@/pages/StatementPage';
import { UNIT_ECONOMICS_VIEWS } from '@/services/unitEconomics/views';

const REPORT_PAGES = [
  // The Budget Builder app (planning variant) opens on the guided workflow's home.
  { path: '/', element: appVariant === 'planning' ? <Navigate to="/planning" replace /> : <HomePage /> },
  { path: '/docs', element: <DocsPage /> },
  { path: '/docs/:slug', element: <DocsPage /> },
  { path: '/pnl', element: <StatementPage statement="pnl" /> },
  {
    path: '/pnl/dashboard',
    element: <StatementPage statement="pnl" dashboard />,
  },
  { path: '/bs', element: <StatementPage statement="bs" /> },
  {
    path: '/bs/dashboard',
    element: <StatementPage statement="bs" dashboard />,
  },
  { path: '/pnl/summary', element: <FinancialSummaryPage /> },
  { path: '/pnl/analyzer', element: <FinancialAnalyzerPage /> },
  { path: '/pnl/detail', element: <ActualsDetailPage /> },
  { path: '/pnl/detail/je', element: <JournalEntryPage /> },
  { path: '/analysis/pnl', element: <PnlAnalysisPage /> },
  { path: '/analysis/expense', element: <ExpenseAnalysisPage /> },
  { path: '/analysis/unit-economics', element: <UnitEconomicsPage /> },
  { path: '/analysis/unit-economics/pareto', element: <ParetoPage section="unit" /> },
  // One route per view (not /:view): a variant keeps or drops each view's own path (routeEnabled).
  ...UNIT_ECONOMICS_VIEWS.filter((v) => v.to !== '/analysis/unit-economics').map((v) => ({ path: v.to, element: <UnitEconomicsPage /> })),
  { path: '/pnl/pareto', element: <ParetoPage section="income" /> },
  { path: '/bs/pareto', element: <ParetoPage section="balance" /> },
  { path: '/cf/pareto', element: <ParetoPage section="cash" /> },
  { path: '/sales/pareto', element: <ParetoPage section="sales" /> },
  { path: '/scorecard', element: <ScorecardPage /> },
  { path: '/cfo/summary', element: <CfoSummaryPage /> },
  { path: '/cfo/insights', element: <CfoInsightsPage /> },
  { path: '/close-status', element: <CloseStatusPage /> },
  { path: '/cfo/income-statement', element: <PeriodAnalysisPage /> },
  { path: '/cfo/balance-sheet', element: <BsAnalysisPage /> },
  { path: '/cfo/balance-sheet/strength', element: <BsAnalysisPage /> },
  { path: '/cfo/balance-sheet/composition', element: <BsAnalysisPage /> },
  { path: '/cfo/balance-sheet/roe', element: <BsAnalysisPage /> },
  { path: '/cf', element: <CashFlowMatrixPage /> },
  { path: '/cfo/cash-flow', element: <CfAnalysisPage /> },
  { path: '/cfo/liquidity', element: <CfAnalysisPage /> },
  { path: '/planning', element: <WorkflowHomePage /> },
  { path: '/planning/opex', element: <OpexPage /> },
  { path: '/planning/depreciation', element: <DepreciationPage /> },
  // Budget Lines: each profit center's full P&L (leads). The OpEx grid it used to be is OpEx on screen (leads).
  { path: '/planning/budget-lines', element: <ContributePage mode="lines" key="lines" /> },
  { path: '/planning/opex-lines', element: <BudgetLinesPage /> },
  { path: '/planning/opex-submissions', element: <OpexSubmissionsPage /> },
  { path: '/planning/sales-projections', element: <SalesProjectionsPage /> },
  { path: '/planning/volume-projection', element: <SalesProjectionsPage focus="volume" key="volume" /> },
  { path: '/planning/price-projection', element: <SalesProjectionsPage focus="price" key="price" /> },
  { path: '/planning/regions', element: <RegionsPage /> },
  { path: '/planning/sap-export', element: <SapExportPage /> },
  { path: '/planning/builder', element: <BuilderPage /> },
  { path: '/planning/submitted', element: <SubmittedPage /> },
  { path: '/planning/contribute', element: <ContributePage /> },
  { path: '/planning/cycles', element: <CyclesPage /> },
  { path: '/planning/drivers', element: <DriversPage /> },
  { path: '/planning/consolidated', element: <ConsolidatedPage /> },
  { path: '/planning/guide', element: <GuidePage /> },
  { path: '/explore', element: <ExplorePage /> },
];

function AuthGuard({
  children,
  requireAuth,
}: {
  children: React.ReactNode;
  requireAuth: boolean;
}) {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-gray-500">Loading...</div>
      </div>
    );
  }

  if (requireAuth && !isAuthenticated) return <Navigate to="/auth" replace />;
  if (!requireAuth && isAuthenticated) return <Navigate to="/" replace />;

  return <>{children}</>;
}

// Every fresh load opens on the landing page. The Fabric iframe and
// post-sign-in reloads otherwise resume on whatever path was last loaded. Without sign-in (STATIC_AUTH) there's
// neither, and deep links (and the GitHub Pages base path) must survive.
if (!STATIC_AUTH && !window.location.pathname.startsWith('/auth')) {
  window.history.replaceState(null, '', `/${window.location.search}${window.location.hash}`);
}

/** Planning state (and its data store) only in builds with Planning pages; the reporting app has no data service. */
const Planning = routeEnabled('/planning/builder') ? PlanningProvider : ({ children }: { children: React.ReactNode }) => <>{children}</>;

function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>
      {/* One provider for every page, so slicers stay in sync across tabs. */}
      <ReportProvider>
        <InsightsProvider>
        <Planning>
        {/* ensure all new routes require auth */}
        <Routes>
          <Route
            path="/auth"
            element={
              <AuthGuard requireAuth={false}>
                <AuthPage />
              </AuthGuard>
            }
          />
          {REPORT_PAGES.filter((p) => routeEnabled(p.path)).map((p) => (
            <Route
              key={p.path}
              path={p.path}
              element={<AuthGuard requireAuth={true}>{p.element}</AuthGuard>}
            />
          ))}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Planning>
        </InsightsProvider>
      </ReportProvider>
    </BrowserRouter>
  );
}

export default App;
