import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/bookmarks.css';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getQuestionBodyHtml(q) {
  const type = q.questionType || 'standard';
  let c = q.contentJson;
  if (typeof c === 'string') {
    try { c = JSON.parse(c); } catch { c = null; }
  }
  if (!c) return `<p>${escapeHtml(q.question || '')}</p>`;

  let html = '';
  if (Array.isArray(c)) {
    c.forEach((blk) => {
      if (blk.type === 'html') html += blk.content || '';
      else html += `<p>${escapeHtml(blk.content || blk.text || '')}</p>`;
    });
    return html;
  }

  if (type === 'multi_statement') {
    if (c.preamble) html += `<p>${escapeHtml(c.preamble)}</p>`;
    if (Array.isArray(c.statements)) {
      html += `<ol style="padding-left:20px;margin:6px 0;">`;
      c.statements.forEach((s) => (html += `<li>${escapeHtml(s.text)}</li>`));
      html += `</ol>`;
    }
    const subQ = c.sub_question || c.question;
    if (subQ) html += `<p>${escapeHtml(subQ)}</p>`;
  } else if (type === 'match_columns' && c.table_data) {
    if (c.text) html += `<p>${escapeHtml(c.text)}</p>`;
    const colA = c.table_data.column_a || [];
    const colB = c.table_data.column_b || [];
    const rows = Math.max(colA.length, colB.length);
    html += `<table class="q-match-table"><thead><tr><th>Column A</th><th>Column B</th></tr></thead><tbody>`;
    for (let i = 0; i < rows; i++) {
      const tA = colA[i] ? `${escapeHtml(colA[i].id)}. ${escapeHtml(colA[i].text)}` : '';
      const tB = colB[i] ? `${escapeHtml(colB[i].id)}. ${escapeHtml(colB[i].text)}` : '';
      html += `<tr><td>${tA}</td><td>${tB}</td></tr>`;
    }
    html += `</tbody></table>`;
  } else if (type === 'assertion_reason') {
    if (c.preamble) html += `<p>${escapeHtml(c.preamble)}</p>`;
    if (c.assertion) html += `<p><strong>Assertion (A):</strong> ${escapeHtml(c.assertion)}</p>`;
    if (c.reason) html += `<p><strong>Reason (R):</strong> ${escapeHtml(c.reason)}</p>`;
  } else if (type === 'sequence_arrangement') {
    if (c.preamble) html += `<p>${escapeHtml(c.preamble)}</p>`;
    if (Array.isArray(c.items)) {
      html += `<ol style="padding-left:20px;margin:6px 0;">`;
      c.items.forEach((s) => (html += `<li>${escapeHtml(s.text)}</li>`));
      html += `</ol>`;
    }
    if (c.sub_question) html += `<p>${escapeHtml(c.sub_question)}</p>`;
  } else if (type === 'comprehension') {
    if (c.passage) html += `<div class="q-passage-box">${escapeHtml(c.passage)}</div>`;
    if (c.question) html += `<p>${escapeHtml(c.question)}</p>`;
  } else {
    html += `<p>${escapeHtml(c.text || q.question || '')}</p>`;
  }
  return html;
}

function getOptionsList(q) {
  let oj = q.optionsJson;
  if (typeof oj === 'string') {
    try { oj = JSON.parse(oj); } catch { oj = null; }
  }
  if (Array.isArray(oj) && oj.length) {
    return oj.map((o) => ({ id: (o.id || '').toLowerCase(), text: o.text || o.html || '' }));
  }
  const opts = [];
  ['a', 'b', 'c', 'd', 'e'].forEach((key) => {
    const val = q[`option${key.toUpperCase()}`];
    if (val) opts.push({ id: key, text: val });
  });
  return opts;
}

function getExplanationHtml(q) {
  let blocks = q.explanationJson;
  if (typeof blocks === 'string') {
    try { blocks = JSON.parse(blocks); } catch { blocks = null; }
  }
  if (Array.isArray(blocks) && blocks.length) {
    let html = '';
    blocks.forEach((b) => {
      if (b.type === 'html') html += b.content || '';
      else if (b.type === 'text') html += `<p style="margin-top:6px;white-space:pre-wrap;">${escapeHtml(b.content)}</p>`;
      else if (b.type === 'table') {
        html += `<table class="q-match-table">`;
        if (Array.isArray(b.headers)) {
          html += `<thead><tr>${b.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
        }
        if (Array.isArray(b.rows)) {
          html += `<tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
        }
        html += `</table>`;
      }
    });
    return html;
  }
  return q.explanation ? `<p style="margin-top:6px;">${escapeHtml(q.explanation)}</p>` : 'No explanation available.';
}

const HAS_MATH_RE = /\$\$|\$|\\\(|\\\[/;
let katexRenderPromise = null;

function RichHtml({ html, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !html || !HAS_MATH_RE.test(html)) return;
    let cancelled = false;
    if (!katexRenderPromise) {
      katexRenderPromise = Promise.all([
        import('katex/dist/contrib/auto-render.mjs'),
        import('katex/dist/katex.min.css'),
      ]).then(([mod]) => mod.default);
    }
    katexRenderPromise.then((renderMathInElement) => {
      if (cancelled || !ref.current || typeof renderMathInElement !== 'function') return;
      renderMathInElement(ref.current, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
          { left: '\\[', right: '\\]', display: true },
        ],
        throwOnError: false,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [html]);
  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

const PAGE_SIZE = 40;

export function BookmarksPage() {
  const queryClient = useQueryClient();
  const [activeSubjectId, setActiveSubjectId] = useState(null);
  const [activeSubSubjectId, setActiveSubSubjectId] = useState(null);
  const [activeTopicId, setActiveTopicId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [shuffleOrder, setShuffleOrder] = useState(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [selectedOpts, setSelectedOpts] = useState({});
  const [openSolutions, setOpenSolutions] = useState({});
  const [openNotes, setOpenNotes] = useState({});
  const [noteDrafts, setNoteDrafts] = useState({});

  const [fcOpen, setFcOpen] = useState(false);
  const [fcIndex, setFcIndex] = useState(0);
  const [fcFlipped, setFcFlipped] = useState(false);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeSubjectId, activeSubSubjectId, activeTopicId, statusFilter, search, shuffleOrder]);

  const { data: hierarchyData } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    staleTime: 30 * 60_000,
  });

  const { data: bmData, isLoading } = useQuery({
    queryKey: ['bookmarked-questions'],
    queryFn: () => apiFetch('/api/user/bookmarked-questions'),
    staleTime: 5 * 60_000,
  });

  const allBookmarks = Array.isArray(bmData) ? bmData : bmData?.questions || [];

  const { subjMap, subSubjMap, topicMap } = useMemo(() => {
    const sm = new Map();
    const ssm = new Map();
    const tm = new Map();
    (hierarchyData?.subjects || []).forEach((x) => sm.set(x.subjectId, x.name));
    (hierarchyData?.subSubjects || []).forEach((x) => ssm.set(x.subSubjectId, x.name));
    (hierarchyData?.topics || []).forEach((x) => tm.set(x.topicId, x.name));
    return { subjMap: sm, subSubjMap: ssm, topicMap: tm };
  }, [hierarchyData]);

  const getSubjectName = (id) => subjMap.get(id) || 'Other';
  const getSubSubjectName = (id) => subSubjMap.get(id) || 'General';
  const getTopicName = (id) => topicMap.get(id) || 'General';

  // Subject strip counts
  const counts = {};
  allBookmarks.forEach((b) => {
    counts[b.subjectId] = (counts[b.subjectId] || 0) + 1;
  });
  const sortedSubjIds = Object.keys(counts)
    .map(Number)
    .sort((a, b) => counts[b] - counts[a]);

  // Hierarchy tree for activeSubjectId
  const tree = {};
  if (activeSubjectId !== null) {
    allBookmarks
      .filter((b) => b.subjectId === activeSubjectId)
      .forEach((b) => {
        const ssId = b.subSubjectId;
        const tId = b.topicId;
        if (!tree[ssId]) tree[ssId] = { name: getSubSubjectName(ssId), count: 0, topics: {} };
        tree[ssId].count += 1;
        if (!tree[ssId].topics[tId]) tree[ssId].topics[tId] = { name: getTopicName(tId), count: 0 };
        tree[ssId].topics[tId].count += 1;
      });
  }

  let filteredBookmarks = allBookmarks.filter((b) => {
    if (activeSubjectId !== null && b.subjectId !== activeSubjectId) return false;
    if (activeSubSubjectId !== null && b.subSubjectId !== activeSubSubjectId) return false;
    if (activeTopicId !== null && b.topicId !== activeTopicId) return false;
    const mStatus = b.masteryStatus || 'review';
    if (statusFilter !== 'All' && mStatus !== statusFilter) return false;
    if (search.trim()) {
      const hay = `${b.question || ''} ${getTopicName(b.topicId)} ${getSubjectName(b.subjectId)} ${b.note || ''}`.toLowerCase();
      if (!hay.includes(search.trim().toLowerCase())) return false;
    }
    return true;
  });

  if (shuffleOrder) {
    const orderMap = new Map(shuffleOrder.map((id, i) => [id, i]));
    filteredBookmarks = [...filteredBookmarks].sort(
      (a, b) => (orderMap.get(a.questionId) ?? 9999) - (orderMap.get(b.questionId) ?? 9999)
    );
  }

  function handleShuffle() {
    const ids = allBookmarks.map((b) => b.questionId);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffleOrder(ids);
  }

  async function patchBookmarkMeta(questionId, payload) {
    await apiFetch(`/api/bookmarks/${encodeURIComponent(questionId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    queryClient.invalidateQueries({ queryKey: ['bookmarked-questions'] });
    queryClient.invalidateQueries({ queryKey: ['bookmarks'] });
  }

  async function removeBookmark(questionId) {
    await apiFetch('/api/bookmarks/toggle', {
      method: 'POST',
      body: JSON.stringify({ questionId }),
    });
    queryClient.invalidateQueries({ queryKey: ['bookmarked-questions'] });
    queryClient.invalidateQueries({ queryKey: ['bookmarks'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-insights'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
  }

  const fcCurrent = filteredBookmarks[fcIndex] || null;

  return (
    <div className="page-bookmarks">
      <div className="bm-container">
        <section className="bm-card bm-header-card">
          <div className="bm-header-top">
            <div className="bm-title-group">
              <h1>Bookmarks</h1>
              <span className="bm-count-chip">{filteredBookmarks.length}</span>
            </div>

            <div className="bm-controls">
              <input
                className="bm-search"
                type="text"
                placeholder="Search bookmarks..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className="bm-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="All">All Status</option>
                <option value="review">Needs Review</option>
                <option value="mastered">Mastered</option>
              </select>
              <button className="btn-secondary" type="button" onClick={handleShuffle}>
                &#128256; Shuffle
              </button>
              <button
                className="btn-primary"
                type="button"
                onClick={() => {
                  if (!filteredBookmarks.length) {
                    alert('No bookmarks to study in Flashcards.');
                    return;
                  }
                  setFcIndex(0);
                  setFcFlipped(false);
                  setFcOpen(true);
                }}
              >
                &#9889; Flashcards
              </button>
            </div>
          </div>

          <div className="bm-subj-strip">
            <button
              className={`bm-subj-pill ${activeSubjectId === null ? 'active' : ''}`}
              type="button"
              onClick={() => {
                setActiveSubjectId(null);
                setActiveSubSubjectId(null);
                setActiveTopicId(null);
              }}
            >
              <span>All Subjects</span>
              <span className="bm-count-chip">{allBookmarks.length}</span>
            </button>

            {sortedSubjIds.map((sid) => (
              <button
                key={sid}
                className={`bm-subj-pill ${activeSubjectId === sid ? 'active' : ''}`}
                type="button"
                onClick={() => {
                  setActiveSubjectId(activeSubjectId === sid ? null : sid);
                  setActiveSubSubjectId(null);
                  setActiveTopicId(null);
                }}
              >
                <span>{getSubjectName(sid)}</span>
                <span className="bm-count-chip">{counts[sid]}</span>
              </button>
            ))}
          </div>
        </section>

        <div className="bm-body-grid">
          <div className="bm-list">
            {isLoading ? (
              <div className="bm-card bm-empty">Loading bookmarks...</div>
            ) : !filteredBookmarks.length ? (
              <div className="bm-card bm-empty">No bookmarked questions found for this filter.</div>
            ) : (
              filteredBookmarks.slice(0, visibleCount).map((q) => {
                const subjName = getSubjectName(q.subjectId);
                const topicName = getTopicName(q.topicId);
                const mStatus = q.masteryStatus || 'review';
                const opts = getOptionsList(q);
                const correctId = (q.correctAnswer || '').toLowerCase();
                const picked = selectedOpts[q.questionId];
                const solOpen = Boolean(openSolutions[q.questionId]);
                const noteOpen = Boolean(openNotes[q.questionId]);
                const sourceHref = q.latestAttemptId
                  ? `/analysis/${q.latestAttemptId}`
                  : q.testId
                  ? `/tests/${q.testId}`
                  : null;

                return (
                  <div key={q.questionId} className="bm-q-card">
                    <div className="bm-q-top">
                      <div className="bm-q-tags">
                        <span className="bm-tag subj">
                          {subjName} &bull; {topicName}
                        </span>
                        {q.askedIn && <span className="bm-tag">{q.askedIn}</span>}
                        <span
                          className={`bm-status-badge ${mStatus}`}
                          title="Click to toggle Mastery"
                          onClick={() =>
                            patchBookmarkMeta(q.questionId, {
                              masteryStatus: mStatus === 'mastered' ? 'review' : 'mastered',
                            })
                          }
                        >
                          {mStatus === 'mastered' ? '✓ Mastered' : 'Needs Review'}
                        </span>
                      </div>
                      <button
                        className="bm-remove-btn"
                        type="button"
                        title="Remove bookmark"
                        onClick={() => removeBookmark(q.questionId)}
                      >
                        &times;
                      </button>
                    </div>

                    <RichHtml className="bm-q-text" html={getQuestionBodyHtml(q)} />

                    {q.note && <div className="bm-note-saved">&#128221; {q.note}</div>}

                    {noteOpen && (
                      <div className="bm-note-box open">
                        <input
                          className="bm-note-input"
                          type="text"
                          value={noteDrafts[q.questionId] ?? q.note ?? ''}
                          onChange={(e) => setNoteDrafts((d) => ({ ...d, [q.questionId]: e.target.value }))}
                          placeholder="Write a quick memory trick or formula..."
                        />
                        <button
                          className="btn-primary"
                          style={{ padding: '4px 12px', fontSize: 11 }}
                          type="button"
                          onClick={async () => {
                            await patchBookmarkMeta(q.questionId, {
                              note: (noteDrafts[q.questionId] ?? q.note ?? '').trim(),
                            });
                            setOpenNotes((n) => ({ ...n, [q.questionId]: false }));
                          }}
                        >
                          Save Note
                        </button>
                      </div>
                    )}

                    <div className="bm-opts-grid">
                      {opts.map((o) => {
                        let cls = 'bm-opt';
                        if (picked) {
                          if (o.id === correctId) cls += ' correct';
                          else if (o.id === picked) cls += ' wrong';
                        }
                        return (
                          <button
                            key={o.id}
                            className={cls}
                            type="button"
                            onClick={() => setSelectedOpts((s) => ({ ...s, [q.questionId]: o.id }))}
                          >
                            <strong>{o.id})</strong> {o.text}
                          </button>
                        );
                      })}
                    </div>

                    {solOpen && (
                      <div className="bm-sol-box open">
                        <strong>Answer: {(q.correctAnswer || '').toUpperCase()}</strong>
                        <RichHtml html={getExplanationHtml(q)} />
                      </div>
                    )}

                    <div className="bm-q-footer">
                      <div style={{ display: 'flex', gap: 10 }}>
                        <button
                          className="bm-link-btn"
                          type="button"
                          onClick={() => setOpenSolutions((s) => ({ ...s, [q.questionId]: !s[q.questionId] }))}
                        >
                          {solOpen ? 'Hide Solution' : 'Show Solution'}
                        </button>
                        <button
                          className="bm-link-btn"
                          type="button"
                          onClick={() => setOpenNotes((n) => ({ ...n, [q.questionId]: !n[q.questionId] }))}
                        >
                          {q.note ? 'Edit Note' : '+ Add Note'}
                        </button>
                      </div>
                      {sourceHref && (
                        <Link to={sourceHref} className="bm-source-link">
                          View Source Test &rarr;
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            {filteredBookmarks.length > visibleCount && (
              <div style={{ display: 'flex', justifyContent: 'center', margin: '14px 0' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                >
                  Show more ({filteredBookmarks.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </div>

          <aside className={`bm-hierarchy-panel ${activeSubjectId !== null ? 'open' : ''}`}>
            <div className="bm-hier-header">
              <span className="bm-hier-title">
                {activeSubjectId !== null ? `${getSubjectName(activeSubjectId)} Hierarchy` : 'Hierarchy'}
              </span>
              <button
                className="bm-remove-btn"
                type="button"
                title="Close"
                onClick={() => {
                  setActiveSubjectId(null);
                  setActiveSubSubjectId(null);
                  setActiveTopicId(null);
                }}
              >
                &times;
              </button>
            </div>
            <div>
              {Object.entries(tree).map(([ssId, info]) => {
                const ssNum = Number(ssId);
                return (
                  <div key={ssId} className="bm-hier-group">
                    <button
                      className={`bm-hier-sub ${activeSubSubjectId === ssNum && activeTopicId === null ? 'active' : ''}`}
                      type="button"
                      onClick={() => {
                        setActiveSubSubjectId(activeSubSubjectId === ssNum && activeTopicId === null ? null : ssNum);
                        setActiveTopicId(null);
                      }}
                    >
                      <span>{info.name}</span>
                      <span>{info.count}</span>
                    </button>
                    <div className="bm-hier-topics">
                      {Object.entries(info.topics).map(([tId, tInfo]) => {
                        const tNum = Number(tId);
                        return (
                          <button
                            key={tId}
                            className={`bm-hier-topic ${activeTopicId === tNum ? 'active' : ''}`}
                            type="button"
                            onClick={() => {
                              setActiveSubSubjectId(ssNum);
                              setActiveTopicId(activeTopicId === tNum ? null : tNum);
                            }}
                          >
                            <span>{tInfo.name}</span>
                            <span>{tInfo.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      </div>

      {fcOpen && fcCurrent && (
        <div className="fc-backdrop open" onClick={() => setFcOpen(false)}>
          <div className="fc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="fc-top">
              <span>
                Card {fcIndex + 1} of {filteredBookmarks.length}
              </span>
              <button
                className="btn-secondary"
                style={{ padding: '4px 10px', fontSize: 12 }}
                type="button"
                onClick={() => setFcOpen(false)}
              >
                &times; Close
              </button>
            </div>
            <div style={{ marginBottom: 12 }}>
              <span className="bm-tag subj">
                {getSubjectName(fcCurrent.subjectId)} &bull; {getTopicName(fcCurrent.topicId)}
              </span>
            </div>
            <RichHtml className="fc-question" html={getQuestionBodyHtml(fcCurrent)} />
            {fcFlipped && (
              <div className="fc-answer open">
                <strong>Answer: {(fcCurrent.correctAnswer || '').toUpperCase()}</strong>
                <RichHtml html={getExplanationHtml(fcCurrent)} />
              </div>
            )}
            <div className="fc-footer">
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn-secondary"
                  type="button"
                  disabled={fcIndex === 0}
                  onClick={() => {
                    setFcIndex((i) => Math.max(0, i - 1));
                    setFcFlipped(false);
                  }}
                >
                  &larr; Prev
                </button>
                <button
                  className="btn-secondary"
                  type="button"
                  disabled={fcIndex >= filteredBookmarks.length - 1}
                  onClick={() => {
                    setFcIndex((i) => Math.min(filteredBookmarks.length - 1, i + 1));
                    setFcFlipped(false);
                  }}
                >
                  Next &rarr;
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn-primary" type="button" onClick={() => setFcFlipped((f) => !f)}>
                  {fcFlipped ? 'Hide Answer' : 'Show Answer'}
                </button>
                <button
                  className="btn-secondary"
                  type="button"
                  onClick={() =>
                    patchBookmarkMeta(fcCurrent.questionId, {
                      masteryStatus: fcCurrent.masteryStatus === 'mastered' ? 'review' : 'mastered',
                    })
                  }
                >
                  {fcCurrent.masteryStatus === 'mastered' ? 'Mark Needs Review' : 'Mark Mastered'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
