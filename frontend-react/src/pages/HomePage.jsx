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

  const { data: insights } = useQuery({
    queryKey: ['dashboard-insights'],
    queryFn: () => apiFetch('/api/dashboard/insights'),
    staleTime: 60_000,
  });

  const { data: recent } = useQuery({
    queryKey: ['dashboard-recent'],
    queryFn: () => apiFetch('/api/dashboard/recent-exams'),
    staleTime: 60_000,
  });

  const exams = recent?.items || [];
  const bars = insights?.bars || [];
  const subjects = stats?.subjects || [];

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
              gap: 12,
            }}
          >
            {[
              { label: 'Questions Solved', value: stats?.total_solved ?? '--' },
              {
                label: 'Overall Accuracy',
                value: insights?.overall_accuracy != null ? `${Number(insights.overall_accuracy).toFixed(1)}%` : '--',
              },
              {
                label: 'Daily Goal',
                value: insights?.daily_goal
                  ? `${insights.daily_goal.solved_today} / ${insights.daily_goal.target}`
                  : '--',
              },
              {
                label: 'Avg Speed',
                value: insights?.avg_speed_sec != null ? `${insights.avg_speed_sec}s / Q` : '--',
              },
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

          {bars.length > 0 && (
            <section className="side-card">
              <div className="side-title">{insights?.bars_title || 'Subject Accuracy'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {bars.map((b) => (
                  <div key={b.name}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                      <span style={{ fontWeight: 600 }}>{b.name}</span>
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 600 }}>{b.pct}%</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: 'var(--surface-soft)', overflow: 'hidden' }}>
                      <div style={{ width: `${b.pct}%`, height: '100%', background: 'var(--accent)', borderRadius: 999 }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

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
                {exams.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'var(--surface-soft)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{item.test_name}</div>
                      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>
                        Score: {item.score} • Questions: {item.total_questions} • Accuracy:{' '}
                        {item.accuracy != null ? `${Number(item.accuracy).toFixed(1)}%` : '--'}
                      </div>
                    </div>
                    {item.review_url && (
                      <a className="btn btn-primary" href={item.review_url}>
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
            <div className="side-title">Solved by Subject</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {subjects.map((s) => (
                <div
                  key={s.name}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 13,
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: 'var(--surface-soft)',
                  }}
                >
                  <span style={{ fontWeight: 500 }}>{s.name}</span>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 700 }}>{s.solved}</span>
                </div>
              ))}
            </div>
          </div>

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
