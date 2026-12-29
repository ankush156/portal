import { memo, useEffect, useMemo, useRef } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import '../styles/rich_question.css';

const HAS_MATH_RE = /\$\$|\$|\\\(|\\\[/;
let katexLoader = null;

function ensureMathRendered(el) {
  if (!el) return;
  const text = el.textContent || '';
  if (!HAS_MATH_RE.test(text) && !HAS_MATH_RE.test(el.innerHTML)) return;
  if (!katexLoader) {
    katexLoader = Promise.all([
      import('katex/dist/contrib/auto-render.mjs'),
      import('katex/dist/katex.min.css'),
    ]).then(([mod]) => mod.default);
  }
  katexLoader.then((renderMathInElement) => {
    if (!el.isConnected || typeof renderMathInElement !== 'function') return;
    renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
        { left: '\\[', right: '\\]', display: true },
      ],
      throwOnError: false,
    });
  });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseMaybeJson(val) {
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return null;
    }
  }
  return val;
}

export function buildQuestionHtml(q, lang = 'en') {
  if (!q) return '';
  const type = q.questionType || q.question_type || 'standard';
  const rawHi = parseMaybeJson(q.contentJsonHi ?? q.content_json_hi);
  const rawEn = parseMaybeJson(q.contentJson ?? q.content_json);
  const c = lang === 'hi' && rawHi ? rawHi : rawEn;
  const legacyText = q.question || '';

  if (!c) {
    return `<p>${escapeHtml(legacyText)}</p>`;
  }

  if (Array.isArray(c)) {
    return c
      .map((blk) => {
        if (!blk) return '';
        if (blk.type === 'html') return `<div class="rq-html-block">${DOMPurify.sanitize(blk.content || '')}</div>`;
        if (blk.type === 'image') return `<img class="rq-img-block" src="${escapeHtml(blk.url || '')}" alt="Question diagram" />`;
        return `<p>${escapeHtml(blk.content || blk.text || '')}</p>`;
      })
      .join('');
  }

  if (type === 'standard') {
    if (c.html) {
      return `<div class="rq-html-block">${DOMPurify.sanitize(c.html)}</div>`;
    }
    const raw = c.text || legacyText;
    if (/<[a-z][\s\S]*>/i.test(raw)) {
      return `<div class="rq-html-block">${DOMPurify.sanitize(raw)}</div>`;
    }
    return String(raw)
      .split('\n\n')
      .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br />')}</p>`)
      .join('');
  }

  if (type === 'statement_evaluation' || type === 'multi_statement') {
    let html = '';
    if (c.preamble) html += `<p class="rq-preamble">${escapeHtml(c.preamble)}</p>`;
    if (Array.isArray(c.statements)) {
      html += `<ol class="rq-statements">${c.statements.map((s) => `<li>${escapeHtml(s.text)}</li>`).join('')}</ol>`;
    }
    const subQ = c.sub_question || c.question || c.text;
    if (subQ) html += `<p class="rq-sub-question">${escapeHtml(subQ)}</p>`;
    return html;
  }

  if (type === 'match_columns' && c.table_data) {
    let html = '';
    if (c.text) html += `<p class="rq-preamble">${escapeHtml(c.text)}</p>`;
    const colA = c.table_data.column_a || [];
    const colB = c.table_data.column_b || [];
    const rows = Math.max(colA.length, colB.length);
    html += `<table class="rq-match-table"><thead><tr><th>Column A</th><th>Column B</th></tr></thead><tbody>`;
    for (let i = 0; i < rows; i += 1) {
      const tA = colA[i] ? `${escapeHtml(colA[i].id)}. ${escapeHtml(colA[i].text)}` : '';
      const tB = colB[i] ? `${escapeHtml(colB[i].id)}. ${escapeHtml(colB[i].text)}` : '';
      html += `<tr><td>${tA}</td><td>${tB}</td></tr>`;
    }
    html += `</tbody></table>`;
    return html;
  }

  if (type === 'assertion_reason') {
    let html = '';
    if (c.preamble) html += `<p class="rq-preamble">${escapeHtml(c.preamble)}</p>`;
    if (c.assertion) {
      html += `<p class="rq-ar-block"><strong>Assertion (A):</strong> ${DOMPurify.sanitize(String(c.assertion))}</p>`;
    }
    if (c.reason) {
      html += `<p class="rq-ar-block"><strong>Reason (R):</strong> ${DOMPurify.sanitize(String(c.reason))}</p>`;
    }
    return html;
  }

  if (type === 'sequence_arrangement') {
    let html = '';
    if (c.preamble) html += `<p class="rq-preamble">${escapeHtml(c.preamble)}</p>`;
    if (Array.isArray(c.items)) {
      html += `<ol class="rq-statements">${c.items.map((item) => `<li>${escapeHtml(item.text)}</li>`).join('')}</ol>`;
    }
    if (c.sub_question) html += `<p class="rq-sub-question">${escapeHtml(c.sub_question)}</p>`;
    return html;
  }

  if (type === 'comprehension') {
    let html = '';
    if (c.passage) html += `<div class="rq-passage-box">${escapeHtml(c.passage)}</div>`;
    if (c.question) html += `<p class="rq-sub-question">${escapeHtml(c.question)}</p>`;
    return html;
  }

  return `<p>${escapeHtml(c.text || legacyText || JSON.stringify(c))}</p>`;
}

export function getQuestionOptions(q, lang = 'en') {
  if (!q) return [];
  const rawHi = parseMaybeJson(q.optionsJsonHi ?? q.options_json_hi);
  const rawEn = parseMaybeJson(q.optionsJson ?? q.options_json);
  const chosen = lang === 'hi' && Array.isArray(rawHi) && rawHi.length ? rawHi : rawEn;
  if (Array.isArray(chosen) && chosen.length) {
    return chosen.map((o) => ({
      id: String(o.id || '').toLowerCase(),
      text: o.text || '',
      html: o.html || '',
      image: o.image || '',
    }));
  }
  const opts = [];
  ['a', 'b', 'c', 'd', 'e'].forEach((key) => {
    const val = q[`option${key.toUpperCase()}`] ?? q[`option_${key}`];
    if (val !== undefined && val !== null && val !== '') {
      opts.push({ id: key, text: String(val), html: '', image: '' });
    }
  });
  return opts;
}

export function buildExplanationHtml(q) {
  if (!q) return '';
  const blocks = parseMaybeJson(q.explanationJson ?? q.explanation_json);
  if (Array.isArray(blocks) && blocks.length) {
    return blocks
      .map((blk) => {
        if (!blk) return '';
        if (blk.type === 'html') {
          return `<div class="rq-html-block">${DOMPurify.sanitize(blk.content || '')}</div>`;
        }
        if (blk.type === 'text') {
          const parsed = marked.parse(String(blk.content || ''));
          return `<div class="rq-exp-text">${DOMPurify.sanitize(parsed)}</div>`;
        }
        if (blk.type === 'table') {
          let tbl = '<table class="rq-exp-table">';
          if (Array.isArray(blk.headers)) {
            tbl += `<thead><tr>${blk.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
          }
          if (Array.isArray(blk.rows)) {
            tbl += `<tbody>${blk.rows.map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody>`;
          }
          tbl += '</table>';
          return tbl;
        }
        if (blk.type === 'image') {
          return `<img class="rq-exp-image" src="${escapeHtml(blk.url || '')}" alt="Explanation diagram" />`;
        }
        return '';
      })
      .join('');
  }
  if (q.explanation) {
    return `<div class="rq-exp-text">${DOMPurify.sanitize(marked.parse(String(q.explanation)))}</div>`;
  }
  return '';
}

export const RichHtmlContent = memo(function RichHtmlContent({ html, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    ensureMathRendered(ref.current);
  }, [html]);
  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});

export function RichOptionLabel({ opt }) {
  const ref = useRef(null);
  const safeHtml = useMemo(() => {
    const raw = opt.html || opt.text || '';
    if (opt.html || /<[a-z][\s\S]*>/i.test(raw)) {
      return DOMPurify.sanitize(raw);
    }
    return null;
  }, [opt.html, opt.text]);

  useEffect(() => {
    ensureMathRendered(ref.current);
  }, [safeHtml, opt.text]);

  if (opt.image) {
    return <img className="opt-img" src={opt.image} alt={`Option ${opt.id}`} />;
  }
  if (safeHtml !== null) {
    return <span ref={ref} className="opt-text" dangerouslySetInnerHTML={{ __html: safeHtml }} />;
  }
  return (
    <span ref={ref} className="opt-text">
      {opt.text}
    </span>
  );
}
