import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { RevisionPage } from './pages/RevisionPage';
import { PreviousYearPage } from './pages/PreviousYearPage';
import { BookmarksPage } from './pages/BookmarksPage';
import { AttemptedTestsPage } from './pages/AttemptedTestsPage';
import { PracticePage } from './pages/PracticePage';
import { MockTestsPage } from './pages/MockTestsPage';
import { HandPickPage } from './pages/HandPickPage';
import { ProfilePage } from './pages/ProfilePage';
import { CompanionHubPage } from './pages/CompanionHubPage';
import { CompanionCalendarPage } from './pages/CompanionCalendarPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/companion/plan/:planId" element={<CompanionCalendarPage />} />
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
    </BrowserRouter>
  );
}
