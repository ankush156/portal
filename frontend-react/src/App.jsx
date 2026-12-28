import { PyqSetup, ScheduledSetup, TestSkeleton } from './pages/PyqSetup';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';

const RevisionPage = lazy(() => import('./pages/RevisionPage').then((m) => ({ default: m.RevisionPage })));
const PreviousYearPage = lazy(() => import('./pages/PreviousYearPage').then((m) => ({ default: m.PreviousYearPage })));
const BookmarksPage = lazy(() => import('./pages/BookmarksPage').then((m) => ({ default: m.BookmarksPage })));
const AttemptedTestsPage = lazy(() => import('./pages/AttemptedTestsPage').then((m) => ({ default: m.AttemptedTestsPage })));
const PracticePage = lazy(() => import('./pages/PracticePage').then((m) => ({ default: m.PracticePage })));
const MockTestsPage = lazy(() => import('./pages/MockTestsPage').then((m) => ({ default: m.MockTestsPage })));
const HandPickPage = lazy(() => import('./pages/HandPickPage').then((m) => ({ default: m.HandPickPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const CompanionHubPage = lazy(() => import('./pages/CompanionHubPage').then((m) => ({ default: m.CompanionHubPage })));
const CompanionAnalyticsPage=lazy(()=>import('./pages/CompanionAnalyticsPage').then(m=>({default:m.CompanionAnalyticsPage})));
const CompanionCalendarPage = lazy(() =>
  import('./pages/CompanionCalendarPage').then((m) => ({ default: m.CompanionCalendarPage }))
);
const CompanionDayEditorPage = lazy(() =>
  import('./pages/CompanionDayEditorPage').then((m) => ({ default: m.CompanionDayEditorPage }))
);
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const AnalysisPage = lazy(() => import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage })));
const TestRunnerPage = lazy(() => import('./pages/TestRunnerPage'));
const PracticeSessionPage = lazy(() => import('./pages/PracticeSessionPage'));
const CustomTestViewPage = lazy(() =>
  import('./pages/CustomTestViewPage').then((m) => ({ default: m.CustomTestViewPage }))
);
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));

function PageFallback() {
  if(/^\/(tests|practice\/session)\//.test(window.location.pathname))return <TestSkeleton/>;
  return (
    <div style={{ padding: 28, color: 'var(--ink-3, #9aa0a6)', fontSize: 14 }}>
      Loading...
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/previous-year/setup/:paper" element={<PyqSetup />} />
          <Route path="/tests/setup/:segment" element={<ScheduledSetup />} />
          <Route path="/tests/:testId" element={<TestRunnerPage />} />
          <Route path="/analysis/:attemptId" element={<AnalysisPage />} />
          <Route path="/practice/session/:sessionId" element={<PracticeSessionPage />} />
          <Route path="/hand-pick/:customMockTestId" element={<CustomTestViewPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/companion/analytics" element={<CompanionAnalyticsPage/>} />
          <Route path="/companion/global" element={<CompanionCalendarPage globalMode />} />
          <Route path="/companion/plan/:planId" element={<CompanionCalendarPage />} />
          <Route path="/companion/plan/:planId/day" element={<CompanionDayEditorPage />} />
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/bookmarks" element={<BookmarksPage />} />
            <Route path="/companion" element={<CompanionHubPage />} />
            <Route path="/companion/join/:inviteCode" element={<CompanionHubPage />} />
            <Route path="/revision" element={<RevisionPage />} />
            <Route path="/previous-year" element={<PreviousYearPage />} />
            <Route path="/attempted" element={<AttemptedTestsPage />} />
            <Route path="/practice" element={<PracticePage />} />
            <Route path="/mock-tests" element={<MockTestsPage />} />
            <Route path="/hand-pick" element={<HandPickPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
