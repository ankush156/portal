import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Shuffle, BookmarkX } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { MathText } from '../components/MathText';

export function BookmarksPage() {
  const queryClient = useQueryClient();
  const [selectedSubject, setSelectedSubject] = useState('All');
  const [search, setSearch] = useState('');
  const [shuffleSeed, setShuffleSeed] = useState(0);

  const { data: hierarchy } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    staleTime: 300_000,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['bookmarked-questions'],
    queryFn: () => apiFetch('/api/user/bookmarked-questions'),
    staleTime: 60_000,
  });

  const subjectMap = {};
  (hierarchy?.subjects || []).forEach((s) => {
    subjectMap[s.subjectId] = s.name;
  });

  const questions = Array.isArray(data) ? data : data?.questions || data?.bookmarks || [];
  const subjCounts = {};
  questions.forEach((q) => {
    const s = q.subjectName || subjectMap[q.subjectId] || 'Other';
    subjCounts[s] = (subjCounts[s] || 0) + 1;
  });

  let filtered = questions.filter((q) => {
    const s = q.subjectName || subjectMap[q.subjectId] || 'Other';
    if (selectedSubject !== 'All' && s !== selectedSubject) return false;
    const text = (q.question || q.questionText || '').toLowerCase();
    if (search && !text.includes(search.toLowerCase())) return false;
    return true;
  });

  if (shuffleSeed > 0) {
    filtered = [...filtered].sort((a, b) =>
      String(a.questionId + shuffleSeed).localeCompare(String(b.questionId + shuffleSeed))
    );
  }

  async function removeBookmark(questionId) {
    await apiFetch(`/api/bookmarks/${encodeURIComponent(questionId)}`, { method: 'DELETE' });
    queryClient.invalidateQueries({ queryKey: ['bookmarked-questions'] });
  }

  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>Bookmarks</h1>
            <p>Review saved questions across subjects without leaving the page</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="search-box">
              <Search size={14} className="search-icon" />
              <input
                type="text"
                placeholder="Search bookmarked questions..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button type="button" className="btn" onClick={() => setShuffleSeed((s) => s + 1)}>
              <Shuffle size={14} />
              <span>Shuffle</span>
            </button>
          </div>
        </div>

        <div className="pill-strip">
          <button
            type="button"
            className={`pill-btn ${selectedSubject === 'All' ? 'active' : ''}`}
            onClick={() => setSelectedSubject('All')}
          >
            All Subjects <span className="pill-cnt">{questions.length}</span>
          </button>
          {Object.entries(subjCounts).map(([subj, cnt]) => (
            <button
              key={subj}
              type="button"
              className={`pill-btn ${selectedSubject === subj ? 'active' : ''}`}
              onClick={() => setSelectedSubject(subj)}
            >
              {subj} <span className="pill-cnt">{cnt}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="body-grid">
        <div className="list-col">
          {isLoading ? (
            <div className="empty-state">Loading bookmarks...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">No bookmarked questions found.</div>
          ) : (
            filtered.slice(0, 50).map((q) => {
              const subjName = q.subjectName || subjectMap[q.subjectId] || 'Question';
              return (
                <article key={q.questionId} className="side-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-dark)' }}>{subjName}</span>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '4px 9px', fontSize: 12 }}
                      onClick={() => removeBookmark(q.questionId)}
                    >
                      <BookmarkX size={13} />
                      <span>Remove</span>
                    </button>
                  </div>
                  <div style={{ fontSize: 14.5, lineHeight: 1.55, color: 'var(--ink)' }}>
                    <MathText text={q.question || q.questionText || ''} />
                  </div>
                </article>
              );
            })
          )}
        </div>

        <aside className="right-col">
          <div className="side-card">
            <div className="side-title">Summary</div>
            <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>
              Showing <strong>{filtered.length}</strong> of <strong>{questions.length}</strong> bookmarked questions.
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
