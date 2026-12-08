import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Moon, Sun, ArrowRight } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useTheme } from '../context/ThemeContext';

export function HomePage() {
  const { isDark, toggleTheme } = useTheme();

  const { data: stats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => apiFetch('/api/dashboard/stats'),
    staleTime: 60_000,
  });

  const { data: recent } = useQuery({
    queryKey: ['dashboard-recent'],
    queryFn: () => apiFetch('/api/dashboard/recent-exams'),
    staleTime: 60_000,
  });

  const exams = recent?.exams || recent?.attempts || [];

  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>Dashboard</h1>
            <p>Track your accuracy, weak areas, and jump right back into practice</p>
          </div>
          <button className="btn" type="button" onClick={toggleTheme}>
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
            <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
        </div>
      </section>

      <div className="body-grid">
        <div className="list-col">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '12px',
            }}
          >
            {[
              { label: 'Total Attempted', value: stats?.totalAttempted ?? stats?.total_attempted ?? '--' },
              { label: 'Avg Accuracy', value: stats?.avgAccuracy != null ? `${Number(stats.avgAccuracy).toFixed(1)}%` : '--' },
              { label: 'Questions Solved', value: stats?.totalQuestions ?? stats?.questionsSolved ?? '--' },
              { label: 'Bookmarked', value: stats?.bookmarksCount ?? stats?.bookmarkedCount ?? '--' },
            ].map((kpi) => (
              <div key={kpi.label} className="side-card">
                <div style={{ fontSize: 12, color: 'var(--ink-3)', fontWeight: 600 }}>{kpi.label}</div>
                <div
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 22,
                    fontWeight: 700,
                    marginTop: 6,
                  }}
                >
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>

          <section className="side-card">
            <div className="side-title">
              <span>Recent Activity</span>
              <Link to="/attempted" className="btn" style={{ padding: '4px 10px', fontSize: 12 }}>
                View All <ArrowRight size={13} />
              </Link>
            </div>
            {exams.length === 0 ? (
              <div className="empty-state">No recent attempts yet. Start a Previous Year or Revision test!</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {exams.slice(0, 5).map((item, idx) => (
                  <div
                    key={item.attemptId || idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'var(--surface-soft)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>
                        {item.title || item.mockName || item.subjectName || 'Practice Test'}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>
                        Accuracy: {item.accuracy != null ? `${Number(item.accuracy).toFixed(1)}%` : '--'}
                      </div>
                    </div>
                    {item.attemptId && (
                      <a className="btn btn-primary" href={`/analysis/${item.attemptId}`}>
                        Analysis
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="right-col">
          <div className="side-card">
            <div className="side-title">Quick Jump</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Link to="/revision" className="btn btn-primary" style={{ justifyContent: 'space-between' }}>
                <span>Start Revision</span>
                <ArrowRight size={14} />
              </Link>
              <Link to="/previous-year" className="btn" style={{ justifyContent: 'space-between' }}>
                <span>Previous Year Papers</span>
                <ArrowRight size={14} />
              </Link>
              <Link to="/bookmarks" className="btn" style={{ justifyContent: 'space-between' }}>
                <span>Review Bookmarks</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
