import * as React from 'react';
import * as runtime from 'react/jsx-runtime';
import { createPortal } from 'react-dom';
import '../styles/companion-v16-move.css';
const minutes = e => e.end_minute - e.start_minute;
const formatDate = e => new Date(e + "T12:00").toLocaleDateString("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric"
});
function defaultLocks(e) {
  return e.segments.map(t => !!t.locked || t.mode === "mock" && e.segments.length > 1);
}
function resizeDurations(e, t) {
  let a = t.locks || defaultLocks(e),
    n = e.segments.map(minutes),
    o = n.map((l, i) => i).filter(l => !a[l] && !e.segments[l].locked);
  if (t.manual) return t.manual.reduce((l, i) => l + i, 0) !== minutes(t) || n.some((l, i) => !o.includes(i) && t.manual[i] !== l) ? null : t.manual;
  let r = minutes(t) - n.reduce((l, i, s) => l + (o.includes(s) ? 0 : i), 0);
  if (!o.length) return r === 0 ? n : null;
  if (t.strategy === "last") {
    let l = n.length - 1;
    return o.includes(l) ? (n[l] += minutes(t) - minutes(e), n[l] >= 15 ? n : null) : null;
  }
  if (r < o.length * 15) return null;
  for (; o.length;) {
    let l = o.reduce((u, f) => u + n[f], 0),
      i = o.findIndex(u => r * n[u] / l < 15),
      [s] = o.splice(i < 0 ? 0 : i, 1);
    n[s] = i < 0 ? Math.min(r - o.length * 15, Math.round(r * n[s] / l)) : 15, r -= n[s];
  }
  return n;
}
function ResizePane({
  settings,
  b: e,
  pending: t,
  fmt: a,
  D: n,
  S: o,
  scope: r,
  result: l,
  save: i,
  error: s,
  anchor: u,
  hour: f,
  start: p,
  end: c
}) {
  let [d, v] = (0, React.useState)(null),
    x = (0, React.useRef)(!1),
    w = e.segments,
    m = t.locks || defaultLocks(e),
    g = t.strategy || "balance",
    h = {
      study: "#c1f6de",
      mock: "#e2d5ff",
      break: "#ffe4b9",
      analysis: "#c9e2ff"
    },
    b = l.changed?.find(C => C.block_id === e.block_id)?.segments,
    k = l.conflicts || [],
    S = settings.conflict || "warn",
    _ = !!l.error || !!k.length && S === "prevent",
    E = k.length > 0 && S !== "allow",
    G = minutes(t) - minutes(e),
    ee = C => C.title || C.mode;
  (0, React.useEffect)(() => {
    !x.current && !_ && !E && !e.series_id && settings.resize === !1 && (x.current = !0, i());
  }, []);
  const [oe,setAnchor]=React.useState(null)
  React.useLayoutEffect(()=>{setAnchor(u.current?.parentElement)},[u]);
  (0, React.useEffect)(() => {
    if (!oe || !b) return;
    let C = oe.style.cssText;
    return Object.assign(oe.style, {
      top: Math.max(0, (t.start_minute / 60 - p) * f) + 2 + "px",
      height: Math.max(12, (Math.min(c * 60, t.end_minute) - Math.max(p * 60, t.start_minute)) * f / 60 - 4) + "px",
      outline: "2px dashed #009868"
    }), () => {
      oe.style.cssText = C;
    };
  }, [oe, t, b]);
  function P(C) {
    let A = b[C]?.start_minute ?? t.end_minute,
      H = C === 0 || C === b.length || m[C - 1] || m[C],
      X = new Set([A]),
      de = Number(settings.snap) || 5;
    if (!H) for (let re = Math.ceil((b[C - 1].start_minute + 15) / de) * de; re <= b[C].end_minute - 15; re += de) X.add(re);
    return (0, runtime.jsxs)("label", {
      children: [C === d ? "Start time" : "End time", (0, runtime.jsx)("select", {
        disabled: H,
        value: A,
        onChange: re => {
          let be = b.map(minutes),
            Ae = +re.target.value - A;
          be[C - 1] += Ae, be[C] -= Ae, n({
            ...t,
            strategy: "manual",
            manual: be
          });
        },
        children: [...X].sort((re, be) => re - be).map(re => (0, runtime.jsx)("option", {
          value: re,
          children: a(re)
        }, re))
      })]
    });
  }
  let R = C => C.stopPropagation();
  return (0, runtime.jsxs)("div", {
    className: "comp-theme-scope rn-shield",
    onClick: R,
    onMouseDown: R,
    onContextMenu: R,
    children: [oe && b && createPortal((0, runtime.jsxs)("div", {
      className: "rn-preview",
      children: [(0, runtime.jsxs)("strong", {
        children: [e.title, " \xB7 ", a(t.start_minute), " \u2013 ", a(t.end_minute)]
      }), b.map((C, A) => (0, runtime.jsxs)("div", {
        style: {
          background: h[C.mode],
          flex: minutes(C)
        },
        children: [ee(C), " \xB7 ", a(C.start_minute), " \u2013 ", a(C.end_minute)]
      }, A))]
    }), oe), (0, runtime.jsxs)("aside", {
      className: "rn-pane",
      role: "dialog",
      "aria-label": "Resize block",
      children: [(0, runtime.jsxs)("header", {
        children: ["Resize block", (0, runtime.jsx)("button", {
          onClick: () => n(null),
          "aria-label": "Close resize",
          children: "\xD7"
        })]
      }), (0, runtime.jsxs)("main", {
        children: [(0, runtime.jsx)("strong", {
          children: e.title
        }), (0, runtime.jsx)("small", {
          children: formatDate(e.block_date)
        }), (0, runtime.jsx)("div", {
          className: "rn-line",
          children: [e, t].map((C, A) => (0, runtime.jsxs)("div", {
            className: "rn-time",
            children: [(0, runtime.jsx)("b", {
              children: A ? "Proposed" : "Current"
            }), a(C.start_minute), " \u2013 ", a(C.end_minute)]
          }, A))
        }), (0, runtime.jsxs)("center", {
          children: [Math.abs(G), " min ", G < 0 ? "shorter" : "longer"]
        }), e.series_id && (0, runtime.jsxs)("label", {
          children: ["Apply to", (0, runtime.jsxs)("select", {
            value: r,
            onChange: C => o(C.target.value),
            children: [(0, runtime.jsx)("option", {
              value: "one",
              children: "This occurrence only"
            }), (0, runtime.jsx)("option", {
              value: "future",
              children: "This and following"
            }), (0, runtime.jsx)("option", {
              value: "all",
              children: "Entire series"
            })]
          })]
        }), (0, runtime.jsxs)("label", {
          children: ["Adjust activities", (0, runtime.jsxs)("select", {
            value: g,
            onChange: C => {
              let A = C.target.value;
              n({
                ...t,
                strategy: A,
                manual: null,
                locks: A === "all" ? w.map(H => !!H.locked) : A === "balance" ? defaultLocks(e) : m
              }), v(A === "manual" ? 0 : null);
            },
            children: [(0, runtime.jsx)("option", {
              value: "balance",
              children: "Balance flexible activities"
            }), (0, runtime.jsx)("option", {
              value: "last",
              children: "Adjust last activity only"
            }), (0, runtime.jsx)("option", {
              value: "all",
              children: "Adjust all activities"
            }), (0, runtime.jsx)("option", {
              value: "manual",
              children: "Manual adjustment"
            })]
          })]
        }), (0, runtime.jsxs)("table", {
          children: [(0, runtime.jsx)("thead", {
            children: (0, runtime.jsxs)("tr", {
              children: [(0, runtime.jsx)("th", {
                children: "Activity"
              }), (0, runtime.jsx)("th", {
                children: "Before"
              }), (0, runtime.jsx)("th", {
                children: "After"
              })]
            })
          }), (0, runtime.jsxs)("tbody", {
            children: [w.map((C, A) => (0, runtime.jsxs)("tr", {
              children: [(0, runtime.jsxs)("td", {
                children: [(0, runtime.jsx)("button", {
                  onClick: () => v(A),
                  children: ee(C)
                }), (0, runtime.jsx)("button", {
                  title: m[A] ? "Unlock duration" : "Lock duration",
                  disabled: !!C.locked,
                  onClick: () => n({
                    ...t,
                    manual: null,
                    locks: m.map((H, X) => A === X ? !H : H),
                    strategy: "manual"
                  }),
                  children: (0, runtime.jsxs)("svg", {
                    width: "14",
                    height: "14",
                    viewBox: "0 0 20 20",
                    stroke: "currentColor",
                    strokeWidth: "1.6",
                    fill: "none",
                    children: [(0, runtime.jsx)("rect", {
                      x: "4",
                      y: "9",
                      width: "12",
                      height: "9",
                      rx: "2"
                    }), (0, runtime.jsx)("path", {
                      d: m[A] ? "M6 9V6a4 4 0 0 1 8 0v3" : "M6 9V6a4 4 0 0 1 8 0"
                    })]
                  })
                })]
              }), (0, runtime.jsxs)("td", {
                children: [minutes(C), " min"]
              }), (0, runtime.jsx)("td", {
                children: b ? minutes(b[A]) + " min" : "\u2014"
              })]
            }, A)), (0, runtime.jsxs)("tr", {
              children: [(0, runtime.jsx)("th", {
                children: "Total"
              }), (0, runtime.jsxs)("th", {
                children: [minutes(e), " min"]
              }), (0, runtime.jsxs)("th", {
                children: [minutes(t), " min"]
              })]
            })]
          })]
        }), b && (0, runtime.jsxs)(runtime.Fragment, {
          children: [(0, runtime.jsx)("strong", {
            children: "New timeline"
          }), (0, runtime.jsx)("div", {
            className: "rn-bar",
            children: b.map((C, A) => (0, runtime.jsx)("button", {
              title: ee(C),
              "aria-label": ee(C),
              "aria-pressed": d === A,
              style: {
                background: h[C.mode],
                flex: minutes(C)
              },
              onClick: () => v(A)
            }, A))
          }), (0, runtime.jsxs)("div", {
            className: "rn-line",
            children: [a(t.start_minute), (0, runtime.jsx)("span", {
              children: a(t.end_minute)
            })]
          }), b[d] ? (0, runtime.jsxs)("section", {
            children: [(0, runtime.jsx)("b", {
              children: ee(b[d])
            }), (0, runtime.jsxs)("div", {
              className: "rn-line",
              children: [P(d), P(d + 1)]
            })]
          }) : (0, runtime.jsx)("small", {
            children: "Select a segment to adjust its times."
          })]
        }), E && k.map(C => (0, runtime.jsxs)("p", {
          children: ["Overlaps ", C.title, " \xB7 ", a(C.start_minute), " \u2013 ", a(C.end_minute)]
        }, C.block_id)), (l.error || s) && (0, runtime.jsx)("p", {
          role: "alert",
          children: l.error || s
        })]
      }), (0, runtime.jsxs)("footer", {
        children: [(0, runtime.jsx)("button", {
          onClick: () => n(null),
          children: "Cancel"
        }), (0, runtime.jsx)("button", {
          disabled: _ || settings.saving,
          onClick: i,
          children: E && !_ ? "Resize anyway" : "Confirm resize"
        })]
      })]
    })]
  });
}
export function adjustedSections(block, target) {
  const next = {
    ...target,
    start_minute: target.start,
    end_minute: target.end
  };
  const durations = target.mode === 'Resize' ? resizeDurations(block, next) : block.segments.map(minutes);
  if (!durations || durations.some(x => x < 15)) return null;
  let pos = target.start;
  return block.segments.map((s, i) => ({
    ...s,
    start_minute: pos,
    end_minute: pos += durations[i]
  }));
}
// Use Portal's scoped blocks and availability API in place of the demo plan store.
export function MoveResizeDialog({
  pending,
  onClose,
  onSave,
  settings,
  blocks,
  fmt: r,
  hour,
  start,
  end,
  anchor,
  onPreview
}) {
  const {
    block: t,
    target
  } = pending;
  const [u, setProposal] = React.useState({
    ...target,
    block_date: target.date,
    start_minute: target.start,
    end_minute: target.end
  });
  const [p, c] = React.useState('one'),
    [d, v] = React.useState(''),
    [saving, setSaving] = React.useState(false);
  const normalize = x => ({
    ...x,
    date: x.block_date,
    start: x.start_minute,
    end: x.end_minute
  });
  const rows = adjustedSections(t, normalize(u));
  const conflicts = x => blocks.filter(y => y.block_id !== t.block_id && y.block_date === x.block_date && y.start_minute < x.end_minute && y.end_minute > x.start_minute);
  const m = conflicts(u),
    g = rows ? '' : 'Unlock another duration or allow more time. Each activity needs 15 minutes.';
  const w = {
    changed: rows ? [{
      ...t,
      ...u,
      segments: rows
    }] : [],
    conflicts: m,
    error: g
  };
  function f(x) {
    if (saving) return;
    if (!x) return onClose();
    setProposal(x);
    v('');
    onPreview({
      block: t,
      target: normalize(x)
    });
  }
  function findSlot() {
    for (let n = u.start_minute + 15; n <= u.start_minute + 14 * 1440; n += 15) {
      const minute = n % 1440,
        day = new Date(Date.parse(u.block_date) + Math.floor(n / 1440) * 86400000).toISOString().slice(0, 10);
      if (minute + minutes(u) > 1440 || day === t.block_date && minute === t.start_minute) continue;
      const x = {
        ...u,
        block_date: day,
        start_minute: minute,
        end_minute: minute + minutes(u)
      };
      if (!conflicts(x).length) return x;
    }
  }
  async function h() {
    if (saving || !rows || m.length && settings.conflict === 'prevent') return;
    setSaving(true);
    try {
      await onSave(t, normalize(u), rows, p === 'future' ? 'next' : p, m.length > 0);
      onClose();
    } catch (error) {
      v(error.message);
      setSaving(false);
    }
  }
  const b = k => r(k.start_minute) + " – " + r(k.end_minute) + " · " + minutes(k) + " min";
  if (u.mode === 'Resize') return createPortal(<ResizePane settings={{
    ...settings,
    saving,
    resize: true
  }} b={t} pending={u} fmt={r} D={f} S={c} scope={p} result={w} save={h} error={d} anchor={anchor} hour={hour} start={start} end={end} />, document.body);
  return createPortal((0, runtime.jsx)("div", {
    className: "comp-theme-scope comp-modal-backdrop grid-confirm",
    onMouseDown: k => k.stopPropagation(),
    onClick: k => {
      k.stopPropagation(), k.target === k.currentTarget && f(null);
    },
    onContextMenu: k => k.stopPropagation(),
    children: (0, runtime.jsxs)("section", {
      className: "comp-modal-card",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": u.mode + " study block",
      children: [(0, runtime.jsxs)("h2", {
        children: [u.mode, " study block?"]
      }), (0, runtime.jsx)("strong", {
        children: t.title
      }), [t, u].map((k, S) => (0, runtime.jsxs)("div", {
        className: "grid-proposal " + (S ? m.length || g ? "bad" : "ok" : ""),
        children: [(0, runtime.jsx)("strong", {
          children: S ? "Proposed" : "Current"
        }), (0, runtime.jsxs)("span", {
          children: [formatDate(k.block_date), (0, runtime.jsx)("br", {}), b(k)]
        })]
      }, S)), t.series_id && (0, runtime.jsxs)("label", {
        children: ["Apply to", (0, runtime.jsxs)("select", {
          value: p,
          onChange: k => {
            c(k.target.value), v("");
          },
          children: [(0, runtime.jsx)("option", {
            value: "one",
            children: "This occurrence only"
          }), (0, runtime.jsx)("option", {
            value: "future",
            children: "This and following occurrences"
          }), (0, runtime.jsx)("option", {
            value: "all",
            children: "Entire series"
          })]
        })]
      }), m.length > 0 && (0, runtime.jsxs)("div", {
        className: "grid-errors",
        children: [(0, runtime.jsx)("strong", {
          children: "Time conflict"
        }), m.map(k => (0, runtime.jsxs)("div", {
          children: [k.title, " \xB7 ", formatDate(k.block_date), " \xB7 ", r(k.start_minute), " \u2013 ", r(k.end_minute), " \xB7 ", Math.max(0, ...w.changed.filter(S => S.block_date === k.block_date && S.block_id !== k.block_id).map(S => Math.min(S.end_minute, k.end_minute) - Math.max(S.start_minute, k.start_minute))), " min overlap"]
        }, k.block_id))]
      }), (g || d) && (0, runtime.jsx)("div", {
        role: "alert",
        className: "grid-errors",
        children: g || d
      }), (0, runtime.jsxs)("footer", {
        children: [(0, runtime.jsx)("button", {
          autoFocus: !0,
          onClick: () => f(null),
          children: "Cancel"
        }), !!m.length && (0, runtime.jsx)("button", {
          onClick: () => {
            let k = findSlot();
            k ? (f(k), v("")) : v("No opening within 14 days. Try another time.");
          },
          children: "Find next available slot"
        }), (0, runtime.jsxs)("button", {
          disabled: !!g || !!m.length && settings.conflict === "prevent",
          className: m.length ? "bad" : "ok",
          onClick: h,
          children: [u.mode, m.length ? " anyway" : " block"]
        })]
      })]
    })
  }), document.body);
}
