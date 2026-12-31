import { tabStore } from '../lib/accountStorage';
import * as React from 'react';
import * as runtime from 'react/jsx-runtime';
import { CompanionActivityDetails, dayIso, atMinute, localClock } from './CompanionActivityDetails';
import '../styles/companion-v16-home.css';
import '../styles/companion-v16-analytics.css';
// v16 presentation with Portal-owned query, date and mutation state.
const avatarColors = ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b'];
const cpRoleLabel = role => ({
  viewer: 'View Only',
  editor: 'Can Edit',
  admin: 'Admin'
})[role] || role;
const cpCanManage = role => ['owner', 'admin'].includes(role);
const dateAtNoon = d => new Date(d + 'T12:00:00');
function shift(d, delta) {
  const value = dateAtNoon(d);
  value.setDate(value.getDate() + delta);
  return dayIso(value);
}
function momentOf(b, minute) {
  const now = new Date(),
    clock = localClock(b.timezone || 'Asia/Kolkata', now);
  return +now - now.getSeconds() * 1000 - now.getMilliseconds() + Date.parse(b.block_date) - Date.parse(clock.day) + (minute - clock.minute) * 60000;
}
const statusOf = (block, s) => s.track?.state || {
  completed: 'Completed',
  partial: 'Partially completed',
  skipped: 'Skipped',
  in_progress: 'In progress',
  rescheduled: 'Rescheduled'
}[s.track?.state_code] || 'Scheduled';
const activityType = s => s.track?.activity_type || s.activity_type || {
  mock: 'Mock tests',
  break: 'Breaks',
  analysis: 'Analysis',
  custom: 'Custom activities'
}[s.mode] || 'Study';
function InlineActivity({
  s,
  b,
  rows,
  plans,
  now
}) {
  const linked = rows.find(x => x.s.segment_id === s.linked_mock_segment_id) || (s.auto_link !== false ? rows.filter(x => x.b === b && x.s.mode === 'mock' && x.s.end_minute <= s.start_minute).at(-1) : null);
  return <CompanionActivityDetails block={b} seg={s} role={b.my_role || plans.find(p => p.plan_id === b.plan_id)?.my_role || 'viewer'} now={now} linkedResult={linked?.s.mock_run} linkedSource={linked?.s} linkedBlock={linked?.b} />;
}
function cpHumanMinutes(value) {
  const minutes = Math.max(0, Math.round(Number(value) || 0)),
    h = Math.floor(minutes / 60),
    m = minutes % 60;
  return h ? h + "h" + (m ? " " + m + "m" : "") : m + "m";
}
function cpRangeText(start, end) {
  return start === end ? start : start + " – " + end;
}
function CPHomeCalendarIcon() {
  return runtime.jsxs("svg", {
    width: 23,
    height: 23,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    children: [runtime.jsx("rect", {
      x: 3,
      y: 5,
      width: 18,
      height: 16,
      rx: 2
    }), runtime.jsx("path", {
      d: "M7 3v4m10-4v4M3 10h18"
    })]
  });
}
function CPHomePinIcon({
  active
}) {
  return runtime.jsx("svg", {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: active ? "currentColor" : "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    children: runtime.jsx("path", {
      d: "m16 3 5 5-3 1-3 4v4l-2 2-4-4-6 6m6-6-4-4 2-2h4l4-3z"
    })
  });
}
function CPHomeActivityIcon({
  kind
}) {
  const d = {
    study: "M12 5c-3-2-6-2-10-1v14c4-1 7-1 10 1m0-14c3-2 6-2 10-1v14c-4-1-7-1-10 1m0-14v14",
    mock: "M5 3h14v18H5zM8 7h8M8 11h2m4 0h2M8 15h2m4 0h2",
    break: "M3 8h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM17 9h3a2 2 0 0 1 0 4h-3M7 2v3m5-3v3",
    analysis: "M3 20V12h4v8zm7 0V7h4v13zm7 0V3h4v17z",
    revision: "M20 7a8 8 0 0 0-14-2L3 8m0-5v5h5m-4 9a8 8 0 0 0 14 2l3-3m0 5v-5h-5",
    custom: "M12 3v18M3 12h18"
  }[kind] || "M4 4h16v16H4z";
  return runtime.jsx("svg", {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    children: runtime.jsx("path", {
      d
    })
  });
}
function Meter({
  value: e
}) {
  return (0, runtime.jsx)("div", {
    className: "an-meter",
    children: (0, runtime.jsx)("i", {
      style: {
        width: e + "%"
      }
    })
  });
}
function cpHomeDayAnchor(rows, date, now = Date.now(), today = dayIso()) {
  if (date !== today || !rows.length) return null;
  const sorted = rows.slice().sort((a, b) => a.s.start_minute - b.s.start_minute || a.s.end_minute - b.s.end_minute);
  const current = sorted.find(r => momentOf(r.b, r.s.start_minute) <= now && now < momentOf(r.b, r.s.end_minute));
  if (current) return {
    ...current,
    kind: "now"
  };
  const future = sorted.find(r => now < momentOf(r.b, r.s.start_minute));
  return future ? {
    ...future,
    kind: "next"
  } : {
    ...sorted.at(-1),
    kind: "past"
  };
}
function CPHomeOverview({
  plans,
  loading,
  onOpen: open
}) {
  return runtime.jsxs("section", {
    className: "cp-home-global",
    children: [runtime.jsxs("div", {
      className: "cp-home-global-main",
      children: [runtime.jsxs("div", {
        className: "cp-home-global-heading",
        children: [runtime.jsx("span", {
          className: "cp-home-calendar-icon",
          children: runtime.jsx(CPHomeCalendarIcon, {})
        }), runtime.jsxs("div", {
          children: [runtime.jsx("h2", {
            children: "Global Calendar"
          }), runtime.jsx("small", {
            children: "Combined calendar · " + plans.length + " plans"
          })]
        })]
      }), runtime.jsx("p", {
        children: "View and manage all your study plans in one place."
      }), runtime.jsx("button", {
        className: "cp-home-open",
        onClick: open,
        children: "Open calendar →"
      })]
    }), runtime.jsx("div", {
      className: "cp-home-global-list",
      "aria-label": "All study plans",
      children: plans.length ? plans.map(p => runtime.jsxs("div", {
        title: p.title,
        children: [runtime.jsx("span", {
          "aria-hidden": true,
          children: "✓"
        }), runtime.jsx("span", {
          children: p.title
        })]
      }, p.plan_id)) : runtime.jsx("small", {
        children: loading ? "Loading…" : "No plans yet"
      })
    })]
  });
}
function CPHomePlanCard({
  plan: N,
  accent,
  open,
  edit,
  share,
  rename,
  remove,
  pin: togglePin,
  analytics
}) {
  const [menu, setMenu] = React.useState(false),
    ref = React.useRef(null),
    pinned = !!N.pinned_at,
    bounds = {
      start: N.week_start || shift(dayIso(),-new Date().getDay()),
      end: N.week_end || shift(dayIso(),6-new Date().getDay())
    },
    stats = N.week_summary || {},
    pct = stats.percent || 0,
    members = N.members || [];
  React.useEffect(() => {
    if (!menu) return;
    const close = e => {
        if (!ref.current?.contains(e.target)) setMenu(false);
      },
      esc = e => {
        if (e.key === "Escape") setMenu(false);
      };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);
  const stop = fn => e => {
    e.stopPropagation();
    setMenu(false);
    fn(e);
  };
  return runtime.jsxs("article", {
    className: "comp-plan-tile cp-home-plan" + (menu ? " cp-home-menu-open" : ""),
    style: {
      "--tile-accent": accent
    },
    tabIndex: 0,
    "aria-label": N.title,
    onClick: open,
    onKeyDown: e => {
      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        open();
      }
    },
    children: [runtime.jsxs("div", {
      className: "comp-tile-top",
      children: [runtime.jsx("span", {
        className: "comp-role-badge " + (N.my_role === "owner" ? "" : N.my_role),
        children: N.my_role === "owner" ? "Owner" : "Shared · " + cpRoleLabel(N.my_role)
      }), runtime.jsxs("div", {
        className: "cp-home-card-tools",
        ref,
        onClick: e => e.stopPropagation(),
        children: [runtime.jsx("button", {
          className: "comp-tile-icon-btn cp-home-pin" + (pinned ? " active" : ""),
          title: pinned ? "Unpin plan" : "Pin plan",
          "aria-label": (pinned ? "Unpin " : "Pin ") + N.title,
          "aria-pressed": pinned,
          onClick: stop(togglePin),
          children: runtime.jsx(CPHomePinIcon, {
            active: pinned
          })
        }), cpCanManage(N.my_role) && runtime.jsx("button", {
          className: "comp-tile-icon-btn",
          title: "Share & Permissions",
          "aria-label": "Share & Permissions",
          onClick: stop(share),
          children: "👥"
        }), cpCanManage(N.my_role) && runtime.jsx("button", {
          className: "comp-tile-icon-btn cp-home-more",
          "aria-label": "More actions for " + N.title,
          title: "More actions",
          "aria-expanded": menu,
          onClick: () => setMenu(v => !v),
          children: "⋮"
        }), menu && runtime.jsxs("div", {
          className: "cp-home-menu",
          children: [runtime.jsx("button", {
            onClick: stop(share),
            children: "Share & Permissions"
          }), runtime.jsx("button", {
            onClick: stop(rename),
            children: "Rename plan"
          }), N.my_role === "owner" && runtime.jsx("button", {
            className: "danger",
            onClick: stop(remove),
            children: "Delete plan"
          })]
        })]
      })]
    }), runtime.jsx("div", {
      className: "comp-tile-title",
      title: N.title,
      children: N.title
    }), runtime.jsx("div", {
      className: "comp-tile-sub",
      children: members.length + " member" + (members.length === 1 ? "" : "s") + " · " + (N.block_count ?? 0) + " scheduled block" + (N.block_count === 1 ? "" : "s")
    }), runtime.jsxs("div", {
      className: "cp-home-card-progress",
      children: [runtime.jsxs("div", {
        className: "an-row",
        children: [runtime.jsx("span", {
          children: "This week"
        }), runtime.jsx("b", {
          children: pct + "%"
        })]
      }), runtime.jsx(Meter, {
        value: Math.min(100, pct)
      }), runtime.jsx("small", {
        className: "cp-v9-range",
        children: bounds.start ? cpRangeText(bounds.start, bounds.end) : ""
      }), runtime.jsxs("div", {
        className: "an-row",
        children: [runtime.jsx("span", {
          children: cpHumanMinutes(stats.actual) + " / " + cpHumanMinutes(stats.planned)
        }), runtime.jsx("button", {
          className: "cp-home-analytics",
          onClick: stop(analytics),
          children: "Analytics →"
        })]
      })]
    }), runtime.jsxs("div", {
      className: "comp-tile-bottom",
      children: [runtime.jsx("div", {
        className: "comp-avatar-stack",
        title: members.map(D => D.name || D.username).join(", "),
        children: members.slice(0, 4).map((D, O) => runtime.jsx("div", {
          className: "comp-mini-av",
          style: {
            background: avatarColors[O % avatarColors.length]
          },
          children: D.avatar_url ? runtime.jsx("img", {
            src: D.avatar_url,
            alt: D.name || D.username
          }) : (D.name || D.username || "U")[0].toUpperCase()
        }, D.user_id))
      }), runtime.jsxs("div", {
        className: "cp-home-card-actions",
        children: [runtime.jsx("button", {
          className: "cp-home-edit",
          title: "Open Single-Day Plan Editor",
          onClick: stop(edit),
          children: "✎ Edit"
        }), runtime.jsx("button", {
          className: "cp-home-open",
          onClick: stop(open),
          children: "Open Calendar →"
        })]
      })]
    })]
  });
}
function CPHomeDayPanel({
  plans,
  loading,
  date,
  setDate,
  blocks: input,
  now,
  format = 12
}) {
  const [collapsed, setCollapsed] = React.useState(() => {
      try {
        return new Set(JSON.parse(tabStore.getItem("companion.home.collapsed.v15") || "[]"));
      } catch {
        return new Set();
      }
    }),
    [selected, setSelected] = React.useState(() => {
      try {
        return tabStore.getItem("companion.home.activity.v15") || null;
      } catch {
        return null;
      }
    }),
    listRef = React.useRef(null),
    manual = React.useRef(false),
    [jump, setJump] = React.useState(0);
  const today = dayIso(now),
    blocks = input.slice().sort((a, b) => a.start_minute - b.start_minute || a.end_minute - b.end_minute || a.block_id.localeCompare(b.block_id));
  const rows = blocks.flatMap(b => (b.segments || []).map(s => ({
      b,
      s,
      status: statusOf(b, s)
    }))).sort((a, b) => a.s.start_minute - b.s.start_minute || a.s.end_minute - b.s.end_minute),
    completed = rows.filter(r => r.status === "Completed").length;
  const anchor = cpHomeDayAnchor(rows, date, +now, today),
    anchorId = anchor?.s.segment_id || "",
    anchorKind = anchor?.kind || "";
  const next = date === today ? rows.find(r => ["Scheduled", "Rescheduled"].includes(r.status) && +now < momentOf(r.b, r.s.start_minute)) : null;
  React.useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || loading || manual.current) return;
    let frame = 0;
    const position = () => {
      if (manual.current || !list.isConnected) return;
      list.style.removeProperty("--cp-anchor-tail");
      if (date !== today || !anchorId) {
        list.scrollTop = 0;
        return;
      }
      const target = list.querySelector("[data-cp-day-anchor]");
      if (!target) return;
      const top = Math.max(0, list.scrollTop + target.getBoundingClientRect().top - list.getBoundingClientRect().top - 8);
      if (anchorKind !== "past") {
        const tail = Math.max(0, Math.ceil(top + list.clientHeight - list.scrollHeight));
        if (tail) list.style.setProperty("--cp-anchor-tail", tail + "px");
      }
      list.scrollTop = top;
    };
    frame = requestAnimationFrame(position);
    return () => cancelAnimationFrame(frame);
  }, [loading, date, today, anchorId, anchorKind, jump]);
  function select(id) {
    setSelected(id);
    try {
      id ? tabStore.setItem("companion.home.activity.v15", id) : tabStore.removeItem("companion.home.activity.v15");
    } catch {}
  }
  function toggleBlock(id) {
    setCollapsed(old => {
      const values = new Set(old);
      values.has(id) ? values.delete(id) : values.add(id);
      try {
        tabStore.setItem("companion.home.collapsed.v15", JSON.stringify([...values]));
      } catch {}
      return values;
    });
  }
  function pick(d) {
    manual.current = false;
    setJump(x => x + 1);
    setDate(d);
    select(null);
    try {
      tabStore.setItem("companion.home.day.v1", d);
    } catch {}
    if (listRef.current) listRef.current.scrollTop = 0;
  }
  const types = {
      Study: "study",
      "Mock tests": "mock",
      Breaks: "break",
      Analysis: "analysis",
      Revision: "revision",
      "Custom activities": "custom"
    },
    fmt = n => format === 24 ? String(Math.floor(n / 60) % 24).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0") : atMinute(n),
    span = r => fmt(r.start_minute) + " – " + fmt(r.end_minute);
  function renderActivity(b, s) {
    const status = statusOf(b, s),
      kind = types[activityType(s)] || "study",
      nextRow = next?.s.segment_id === s.segment_id,
      current = date === today && ["Scheduled", "Rescheduled"].includes(status) && +now >= momentOf(b, s.start_minute) && +now < momentOf(b, s.end_minute),
      label = nextRow ? "Next" : current ? "Scheduled" : status === "Scheduled" ? "Upcoming" : status === "Partially completed" ? "Partial" : status,
      badge = label === "Completed" ? "done" : label === "Partial" || label === "Skipped" || label === "Missed" ? "partial" : label === "Next" || label === "In progress" ? "next" : "upcoming",
      title = s.title || b.title || "Activity",
      open = selected === s.segment_id;
    const active = anchorId === s.segment_id && anchorKind === "now",
      anchorIsChild = anchorId === s.segment_id && (b.segments || []).slice().sort((a, b) => a.start_minute - b.start_minute || a.end_minute - b.end_minute)[0]?.segment_id !== s.segment_id;
    return runtime.jsxs("div", {
      className: "cp-home-subactivity " + (open ? "expanded" : "") + (active ? " cp-home-active-now" : ""),
      "data-cp-day-anchor": anchorIsChild ? "" : undefined,
      children: [runtime.jsxs("button", {
        type: "button",
        className: "cp-home-day-row " + kind,
        onClick: () => select(open ? null : s.segment_id),
        "aria-expanded": open,
        "aria-label": (open ? "Collapse " : "Expand ") + title + ", " + span(s) + ", " + label,
        title: title + " · " + span(s),
        children: [runtime.jsx("span", {
          className: "cp-home-day-icon",
          children: runtime.jsx(CPHomeActivityIcon, {
            kind
          })
        }), runtime.jsxs("span", {
          className: "cp-home-day-label",
          children: [runtime.jsx("b", {
            children: title
          }), runtime.jsx("small", {
            className: "cp-home-day-time",
            children: span(s)
          })]
        }), runtime.jsxs("span", {
          className: "cp-home-activity-badges",
          children: [active && runtime.jsx("span", {
            className: "cp-home-now-badge",
            children: "Now"
          }), runtime.jsx("span", {
            className: "cp-home-status " + badge,
            children: (label === "Completed" ? "✓ " : "") + label
          })]
        }), runtime.jsx("span", {
          className: "cp-home-chevron",
          "aria-hidden": true,
          children: open ? "⌃" : "⌄"
        })]
      }), open && runtime.jsx("div", {
        className: "dn cp-home-inline-detail",
        children: runtime.jsx(InlineActivity, {
          s,
          b,
          rows,
          plans,
          now
        }, s.segment_id)
      })]
    }, b.block_id + "-" + s.segment_id);
  }
  return runtime.jsxs("aside", {
    className: "cp-home-day-panel",
    "aria-label": "Today's Plan",
    children: [runtime.jsxs("div", {
      className: "cp-home-day-title",
      children: [runtime.jsx(CPHomeCalendarIcon, {}), runtime.jsx("h2", {
        children: "Today's Plan"
      })]
    }), runtime.jsxs("div", {
      className: "cp-home-day-date",
      children: [runtime.jsx("button", {
        "aria-label": "Previous day",
        title: "Previous day",
        onClick: () => pick(shift(date, -1)),
        children: "‹"
      }), runtime.jsx("strong", {
        "aria-live": "polite",
        children: dateAtNoon(date).toLocaleDateString("en-GB", {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: dateAtNoon(date).getFullYear() !== new Date().getFullYear() ? "numeric" : undefined
        })
      }), runtime.jsx("button", {
        "aria-label": "Next day",
        title: "Next day",
        onClick: () => pick(shift(date, 1)),
        children: "›"
      }), runtime.jsx("button", {
        className: "cp-home-today",
        onClick: () => pick(today),
        children: "Today"
      })]
    }), runtime.jsxs("div", {
      className: "cp-home-day-progress",
      children: [runtime.jsx("span", {
        children: loading ? "Loading…" : completed + " of " + rows.length + " completed"
      }), runtime.jsx("div", {
        className: "an-meter",
        role: "progressbar",
        "aria-label": "Activities completed",
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": rows.length ? Math.round(100 * completed / rows.length) : 0,
        children: runtime.jsx("i", {
          style: {
            width: (rows.length ? 100 * completed / rows.length : 0) + "%"
          }
        })
      })]
    }), runtime.jsx("div", {
      className: "cp-home-day-list",
      ref: listRef,
      onWheel: () => {
        manual.current = true;
      },
      onTouchStart: () => {
        manual.current = true;
      },
      onPointerDown: () => {
        manual.current = true;
      },
      onKeyDown: () => {
        manual.current = true;
      },
      children: loading ? runtime.jsx("p", {
        className: "cp-home-day-empty",
        children: "Loading activities…"
      }) : !blocks.length ? runtime.jsxs("div", {
        className: "cp-home-day-empty",
        children: [runtime.jsx(CPHomeCalendarIcon, {}), runtime.jsx("strong", {
          children: "No activities scheduled"
        }), runtime.jsx("span", {
          children: "Select another day or open a study plan."
        })]
      }) : blocks.map(b => {
        const closed = collapsed.has(b.block_id),
          children = (b.segments || []).slice().sort((a, b) => a.start_minute - b.start_minute || a.end_minute - b.end_minute),
          count = children.filter(s => statusOf(b, s) === "Completed").length,
          planName = b.cpPlanTitle || plans.find(p => p.plan_id === b.plan_id)?.title || "Study plan";
        const accent = {
          green: "#10b981",
          blue: "#3b82f6",
          purple: "#8b5cf6",
          amber: "#f59e0b",
          orange: "#f59e0b",
          red: "#ef4444"
        }[b.color] || "#10b981";
        const anchorGroup = anchor?.b.block_id === b.block_id,
          anchorHeader = anchorGroup && (closed || children[0]?.segment_id === anchorId);
        return runtime.jsxs("section", {
          className: "cp-home-day-block" + (anchorGroup && anchorKind === "now" ? " cp-home-current-block" : ""),
          "data-cp-day-anchor": anchorHeader ? "" : undefined,
          style: {
            "--block-accent": accent
          },
          children: [runtime.jsxs("button", {
            className: "cp-home-block-head",
            type: "button",
            "aria-expanded": !closed,
            "aria-label": (closed ? "Expand block " : "Collapse block ") + (b.title || "Study Block") + ", " + span(b),
            onClick: () => toggleBlock(b.block_id),
            children: [runtime.jsxs("span", {
              className: "cp-home-block-name",
              children: [runtime.jsx("b", {
                title: b.title,
                children: b.title || "Study Block"
              }), runtime.jsx("small", {
                children: span(b)
              }), runtime.jsx("small", {
                title: planName,
                children: "Plan: " + planName
              })]
            }), runtime.jsxs("span", {
              className: "cp-home-block-meta",
              children: [runtime.jsx("small", {
                children: count + "/" + children.length
              }), runtime.jsx("span", {
                className: "cp-home-chevron",
                "aria-hidden": true,
                children: closed ? "⌄" : "⌃"
              })]
            })]
          }), !closed && runtime.jsx("div", {
            className: "cp-home-block-children",
            children: children.map(s => renderActivity(b, s))
          })]
        }, b.plan_id + "-" + b.block_id);
      })
    })]
  });
}
export { CPHomeOverview as V16GlobalCard, CPHomePlanCard as V16PlanCard, CPHomeDayPanel as V16HomeDay, Meter as V16Meter, cpHumanMinutes };
