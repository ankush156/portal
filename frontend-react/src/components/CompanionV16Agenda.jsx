import * as Zr from 'react';
import * as et from 'react/jsx-runtime';
import { useQueryClient } from '@tanstack/react-query';
import { CircleDashed, CirclePlay, CircleCheck, Clock, SkipForward, CalendarClock, CircleAlert } from 'lucide-react';
import { ModeIcon } from './CompanionV16Card';
import { dayIso, invalidateCompanion } from './CompanionActivityDetails';
import { apiFetch } from '../lib/api';
import '../styles/companion-v16-agenda.css';
const wm = {
  Scheduled: [CircleDashed, "var(--c-muted)"],
  "In progress": [CirclePlay, "var(--c-blue)"],
  Completed: [CircleCheck, "var(--c-accent-text)"],
  "Partially completed": [Clock, "var(--c-amber)"],
  Skipped: [SkipForward, "var(--c-rose)"],
  Rescheduled: [CalendarClock, "var(--c-purple)"],
  Missed: [CircleAlert, "#bd596a"]
};
const cpIsGlobal = id => id === 'global';
const cpCanEdit = role => ['editor', 'admin', 'owner'].includes(role);
const Xr = (block, seg) => seg.track?.state || 'Scheduled';
const Pi = seg => seg.track?.activity_type || seg.activity_type || {
  analysis: 'Analysis',
  break: 'Breaks',
  custom: 'Custom activities'
}[seg.mode] || 'Study';
export function CompanionAgenda({
  plans: Ce,
  settings,
  fmtMinute: e,
  blocks: t,
  plan: a,
  people: n,
  show: o,
  loading: r
}) {
  let l = useQueryClient(),
    [saving, setSaving] = Zr.useState(false),
    [i, s] = (0, Zr.useState)(!1),
    [u, f] = (0, Zr.useState)([]),
    [p, c] = (0, Zr.useState)(!1),
    [d, v] = (0, Zr.useState)(() => dayIso(new Date(Date.now() + 864e5))),
    [x, w] = (0, Zr.useState)("09:00"),
    [m, g] = (0, Zr.useState)(""),
    h = t.flatMap(P => P.segments.map(R => ({
      s: R,
      b: P,
      state: Xr(P, R)
    }))).sort((P, R) => P.b.block_date.localeCompare(R.b.block_date) || P.s.start_minute - R.s.start_minute),
    b = t.flatMap(P => P.segments.map(R => ({
      s: R,
      b: P,
      state: Xr(P, R)
    }))).filter(P => ["Skipped", "Partially completed"].includes(P.state)).sort((P, R) => P.b.block_date.localeCompare(R.b.block_date) || P.s.start_minute - R.s.start_minute),
    k = i ? b : h,
    S = k.filter(P => !P.b.locked && !P.s.locked),
    _ = S.filter(P => u.includes(P.s.segment_id)),
    E = _.length,
    G = !!a && cpCanEdit(a.my_role) && !cpIsGlobal(a.plan_id);
  function ee(P) {
    f(P), c(!1), g("");
  }
  async function oe(action) {
    if (saving || !E) return;
    const [hour, minute] = x.split(':').map(Number);
    const moving = action === 'Rescheduled';
    if (moving && (!x || !d)) {
      g("Choose a date and time.");
      return;
    }
    const request = {
      action,
      segment_ids: _.map(row => row.s.segment_id),
      versions: Object.fromEntries(_.map(row => [row.b.block_id, row.b.version])),
      ...(moving ? {
        block_date: d,
        start_minute: hour * 60 + minute
      } : {})
    };
    const send = allow_overlap => apiFetch('/api/companion/plans/' + encodeURIComponent(a.plan_id) + '/agenda', {
      method: 'POST',
      body: JSON.stringify({
        ...request,
        allow_overlap
      })
    });
    setSaving(true);
    try {
      try {
        await send(settings.conflict === 'allow');
      } catch (err) {
        if (err.status !== 409 || settings.conflict !== 'warn' || !err.message.includes('Time conflict') || !window.confirm(err.message + ' Continue?')) throw err;
        await send(true);
      }
      ee([]);
      invalidateCompanion(l);
      l.invalidateQueries({
        queryKey: ['companion-history', a.plan_id]
      });
    } catch (err) {
      g(err.message);
    } finally {
      setSaving(false);
    }
  }
  async function backlog(id) {
    if (saving) return;
    setSaving(true);
    try {
      await apiFetch('/api/companion/plans/' + encodeURIComponent(a.plan_id) + '/backlog', {
        method: 'POST',
        body: JSON.stringify({
          source_segment_id: id
        })
      });
      ee([]);
      l.invalidateQueries({
        queryKey: ['companion-backlog', a.plan_id]
      });
      invalidateCompanion(l);
    } catch (err) {
      g(err.message);
    } finally {
      setSaving(false);
    }
  }
  return (0, et.jsxs)("div", {
    className: "sd-agenda bulk",
    inert: saving || undefined,
    children: [(0, et.jsxs)("div", {
      className: "bulk-tools",
      children: [G && (0, et.jsxs)("label", {
        children: [(0, et.jsx)("input", {
          type: "checkbox",
          checked: !!E && E === S.length,
          disabled: !S.length,
          onChange: P => ee(P.target.checked ? S.map(R => R.s.segment_id) : [])
        }), " Select all"]
      }), (0, et.jsxs)("button", {
        "aria-pressed": !i,
        onClick: () => {
          s(!1), ee([]);
        },
        children: ["All activities (", h.length, ")"]
      }), (0, et.jsxs)("button", {
        "aria-pressed": i,
        onClick: () => {
          s(!0), ee([]);
        },
        children: ["Reschedule (", b.length, ")"]
      })]
    }), !k.length && (0, et.jsx)("p", {
      children: r ? "Loading activities\u2026" : i ? "No incomplete or skipped activities." : "No matching activities this week."
    }), k.map(({
      b: P,
      s: R,
      state: C
    }, A) => {
      let people = cpIsGlobal(a?.plan_id) ? Ce.find(re => re.plan_id === P.plan_id)?.members || [] : n,
        H = R.assignee && people.find(re => String(re.user_id) === String(R.assignee)),
        X = H?.name || H?.username,
        de = R.segment_id;
      const [StatusIcon, statusColor] = wm[C] || wm.Scheduled,
        eligible = G && !P.locked && !R.locked && ["Scheduled", "Rescheduled", "Skipped", "Partially completed", "Missed"].includes(C);
      return (0, et.jsxs)(Zr.Fragment, {
        children: [k[A - 1]?.b.block_date !== P.block_date && (0, et.jsx)("h2", {
          children: new Date(P.block_date + "T12:00").toLocaleDateString("en-US", {
            weekday: "long",
            month: "short",
            day: "numeric"
          })
        }), (0, et.jsxs)("div", {
          className: "bulk-row",
          children: [G && (0, et.jsx)("input", {
            type: "checkbox",
            disabled: !!P.locked || !!R.locked,
            title: P.locked ? "Locked" : void 0,
            "aria-label": "Select " + R.title,
            checked: u.includes(de),
            onChange: re => ee(re.target.checked ? [...u, de] : u.filter(be => be !== de))
          }), (0, et.jsxs)("button", {
            className: "sd-item cp-v9-agenda-item " + (R.mode === "mock" ? "purple" : ""),
            "data-mode": R.mode,
            onClick: re => o(re, P, R),
            children: [(0, et.jsxs)("span", {
              className: "cp-v9-agenda-time",
              children: [e(R.start_minute), " – ", e(R.end_minute)]
            }), (0, et.jsxs)("div", {
              className: "cp-v9-agenda-copy",
              children: [(0, et.jsxs)("b", {
                children: [P.locked ? "Locked · " : "", R.title]
              }), (0, et.jsxs)("small", {
                children: [P.plan_title || a?.title, " · ", (0, et.jsxs)("span", {
                  className: "cp-v9-agenda-type",
                  children: [(0, et.jsx)(ModeIcon, {
                    mode: R.mode
                  }), R.mode === "mock" ? "Mock test" : Pi(R)]
                })]
              })]
            }), X && (0, et.jsx)("span", {
              className: "sd-who",
              title: X,
              "aria-label": "Assigned to " + X,
              children: X[0]?.toUpperCase()
            }), (0, et.jsxs)("span", {
              className: "cp-v9-status",
              style: {
                "--cp-status": statusColor
              },
              title: C,
              children: [(0, et.jsx)(StatusIcon, {
                size: 13
              }), C === "Partially completed" ? "Partial " + (R.track?.percent || 0) + "%" : C === "Scheduled" ? "Upcoming" : C]
            })]
          }), eligible && (0, et.jsxs)("div", {
            className: "cp-v9-agenda-actions",
            children: [(0, et.jsx)("button", {
              className: "cp-recovery-move",
              type: "button",
              onClick: () => {
                ee([de]);
                c(!0);
              },
              children: "Reschedule"
            }), i && (0, et.jsx)("button", {
              className: "cp-recovery-move",
              type: "button",
              onClick: () => backlog(de),
              children: "To backlog"
            })]
          })]
        })]
      }, de);
    }), G && E > 0 && (0, et.jsxs)("footer", {
      className: "bulk-tools",
      children: [(0, et.jsxs)("strong", {
        children: [E, " selected"]
      }), p ? (0, et.jsxs)(et.Fragment, {
        children: [(0, et.jsxs)("span", {
          children: ["Back to back \xB7 ", _.reduce((P, {
            s: R
          }) => P + R.end_minute - R.start_minute, 0), " min"]
        }), (0, et.jsx)("input", {
          "aria-label": "New date",
          type: "date",
          value: d,
          onChange: P => v(P.target.value)
        }), (0, et.jsx)("input", {
          "aria-label": "Start time",
          type: "time",
          value: x,
          onChange: P => w(P.target.value)
        }), (0, et.jsx)("button", {
          onClick: () => {
            c(!1), g("");
          },
          children: "Cancel"
        }), (0, et.jsx)("button", {
          className: "go",
          onClick: () => oe("Rescheduled"),
          children: "Move activities"
        })]
      }) : (0, et.jsxs)(et.Fragment, {
        children: [(0, et.jsx)("button", {
          onClick: () => ee([]),
          children: "Clear"
        }), (0, et.jsx)("button", {
          onClick: () => oe("Skipped"),
          children: "Mark skipped"
        }), (0, et.jsx)("button", {
          onClick: () => oe("Completed"),
          children: "Mark completed"
        }), (0, et.jsx)("button", {
          className: "go",
          onClick: () => c(!0),
          children: "Reschedule"
        })]
      }), m && (0, et.jsx)("small", {
        role: "alert",
        children: m
      })]
    }), !E && m && (0, et.jsx)("small", {
      role: "alert",
      children: m
    })]
  });
}
