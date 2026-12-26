import * as React from 'react';
import * as runtime from 'react/jsx-runtime';
import { ClipboardList, ChartColumn, Coffee, BookOpen, Pencil, MoreHorizontal, Lock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
// Recovered v16 card render tree and in-column expansion, using Portal's event handlers.
export function ModeIcon({
  mode: e
}) {
  let t = {
    mock: ClipboardList,
    break: Coffee,
    analysis: ChartColumn
  }[e] || BookOpen;
  return (0, runtime.jsx)(t, {
    className: "cardIcon " + e,
    "aria-hidden": !0,
    size: 13,
    strokeWidth: 2
  });
}
function CardTools({
  menu: e,
  edit: t
}) {
  return (0, runtime.jsxs)("span", {
    className: "blocktools cardTools",
    onClick: a => a.stopPropagation(),
    children: [t && (0, runtime.jsx)("button", {
      title: "Edit block",
      "aria-label": "Edit block",
      onClick: t,
      children: (0, runtime.jsx)(Pencil, {
        size: 14
      })
    }), (0, runtime.jsx)("button", {
      title: "More actions",
      "aria-label": "More actions",
      onClick: e,
      children: (0, runtime.jsx)(MoreHorizontal, {
        size: 15
      })
    })]
  });
}
function cpV9Visible(rows, height, hasSource = false) {
  const header = hasSource ? 43 : 30,
    available = Math.max(0, height - header - 5);
  if (available >= rows.length * 29 + Math.max(0, rows.length - 1) * 2) return rows.length;
  return Math.max(0, Math.min(rows.length, Math.floor((available - 15) / 31)));
}
function cpV6TimeRange(fmt, start, end) {
  let a = fmt(start),
    b = fmt(end),
    am = a.match(/\s(AM|PM)$/i),
    bm = b.match(/\s(AM|PM)$/i);
  if (am && bm && am[1].toUpperCase() === bm[1].toUpperCase()) a = a.slice(0, -am[0].length);
  return a + "–" + b;
}
function cpV9CompactRange(fmt, start, end) {
  const a = fmt(start),
    b = fmt(end),
    am = a.match(/\s(AM|PM)$/i),
    bm = b.match(/\s(AM|PM)$/i);
  if (!am || !bm) return {
    core: a + "–" + b,
    suffix: ""
  };
  const strip = (text, meridiem) => text.slice(0, -meridiem[0].length).replace(/:00$/, "");
  const aa = strip(a, am),
    bb = strip(b, bm);
  if (am[1] === bm[1]) return {
    core: aa + "–" + bb,
    suffix: " " + bm[1]
  };
  return {
    core: aa + am[1][0] + "–" + bb + bm[1][0],
    suffix: ""
  };
}
function CPV9Range({
  fmt,
  start,
  end
}) {
  const q = cpV9CompactRange(fmt, start, end);
  return (0, runtime.jsxs)(runtime.Fragment, {
    children: [(0, runtime.jsx)("span", {
      className: "cp-v9-time-full",
      children: cpV6TimeRange(fmt, start, end)
    }), (0, runtime.jsxs)("span", {
      className: "cp-v9-time-compact",
      children: [q.core, (0, runtime.jsx)("span", {
        className: "cp-v9-meridiem",
        children: q.suffix
      })]
    })]
  });
}
function cpV9Group({
  block,
  fmt,
  rows,
  limit = rows.length,
  editing = false
}) {
  return (0, runtime.jsxs)(runtime.Fragment, {
    children: [(0, runtime.jsxs)("div", {
      className: "gcal-event-head",
      children: [(0, runtime.jsx)("div", {
        className: "gcal-event-head-row",
        children: (0, runtime.jsxs)("span", {
          className: "gcal-event-title",
          children: [(0, runtime.jsx)(ModeIcon, {
            mode: rows[0]?.mode
          }), (0, runtime.jsx)("span", {
            className: "cp-v5-main-name",
            title: block.title || rows[0]?.title || "Study Block",
            children: block.title || rows[0]?.title || "Study Block"
          })]
        })
      }), (0, runtime.jsx)("span", {
        className: "gcal-event-time",
        title: fmt(block.start_minute) + " – " + fmt(block.end_minute),
        children: (0, runtime.jsx)(CPV9Range, {
          fmt,
          start: block.start_minute,
          end: block.end_minute
        })
      })]
    }), (0, runtime.jsx)("div", {
      className: "gcal-seg-list",
      children: rows.map((seg, i) => (0, runtime.jsxs)("div", {
        className: "gcal-seg-chip",
        "data-cp-hover-extra": i >= limit ? "true" : void 0,
        "data-mood": seg.mode,
        style: {
          flex: Math.max(1, seg.end_minute - seg.start_minute) + " 1 0%"
        },
        children: [(0, runtime.jsx)(ModeIcon, {
          mode: seg.mode
        }), (0, runtime.jsxs)("div", {
          className: "cp-v6-activity-text",
          children: [(0, runtime.jsx)("div", {
            className: "gcal-seg-chip-title",
            children: seg.title || block.title || "Study"
          }), (0, runtime.jsx)("span", {
            className: "gcal-seg-chip-time",
            children: (0, runtime.jsx)(CPV9Range, {
              fmt,
              start: seg.start_minute,
              end: seg.end_minute
            })
          })]
        })]
      }, seg.uid || seg.segment_id || i))
    }), limit < rows.length && (0, runtime.jsx)("small", {
      className: "cp-v9-more",
      children: "+" + (rows.length - limit) + " more"
    }), (0, runtime.jsx)("small", {
      className: "cp-v9-narrow-more",
      children: rows.length + " activities"
    })]
  });
}
function cpV10RightOpen() {
  return !!document.querySelector(".cp-v16-calendar .gcal-rail-drawer.open");
}
function CPV9Peek({
  block,
  fmt,
  rows,
  limit
}) {
  const marker = (0, React.useRef)(null);
  (0, React.useEffect)(() => {
    const anchor = marker.current?.parentElement;
    if (!anchor) return;
    let timer = null,
      observer = null,
      expanded = false,
      returnTimer = null;
    const vars = ["--cp-v11-top", "--cp-v11-left", "--cp-v11-width", "--cp-v11-height"];
    function close(anim = true) {
      clearTimeout(timer);
      timer = null;
      observer?.disconnect();
      observer = null;
      if (!expanded) return;
      expanded = false;
      if (anim) {
        anchor.classList.add("cp-v11-returning");
        clearTimeout(returnTimer);
        returnTimer = setTimeout(() => anchor.classList.remove("cp-v11-returning"), 155);
      }
      anchor.classList.remove("cp-v11-expanded");
      vars.forEach(x => anchor.style.removeProperty(x));
    }
    function clipped() {
      return anchor.clientWidth < 116 || limit < rows.length || anchor.clientHeight < 33 || [...anchor.querySelectorAll(".cp-v5-main-name,.gcal-seg-chip-title,.gcal-event-time,.gcal-seg-chip-time")].some(x => x.clientWidth > 0 && (x.scrollWidth > x.clientWidth + 2 || x.scrollHeight > x.clientHeight + 2));
    }
    function show(ev) {
      if (ev?.buttons || cpV10RightOpen() || expanded || !clipped()) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (cpV10RightOpen() || !anchor.isConnected || !clipped()) return;
        const col = anchor.closest(".gcal-day-col"),
          scroller = anchor.closest(".gcal-cal-body");
        if (!col) return;
        const day = col.getBoundingClientRect(),
          orig = anchor.getBoundingClientRect(),
          visible = scroller?.getBoundingClientRect();
        const minX = day.left + 2,
          maxX = day.right - 2,
          width = Math.min(maxX - minX, Math.max(orig.width, Math.min(275, maxX - minX)));
        const left = Math.max(minX, Math.min(maxX - width, orig.left));
        const topEdge = Math.max(day.top, visible?.top || 70, 70),
          bottomEdge = Math.min(day.bottom, visible?.bottom || innerHeight - 6, innerHeight - 6);
        if (width < 45 || bottomEdge - topEdge < 36) return;
        const rendered = anchor.querySelector(".gcal-seg-list"),
          showRows = rendered && getComputedStyle(rendered).display !== "none";
        const count = showRows ? rendered.querySelectorAll(".gcal-seg-chip").length : 0;
        const titleLines = Math.max(1, Math.ceil(String(block.title || "").length / Math.max(10, Math.floor((width - 42) / 6))));
        const desired = Math.max(orig.height, 46 + Math.min(64, titleLines * 13) + count * (width < 150 ? 36 : 33) + (block.cpPlanTitle ? 14 : 0));
        const height = Math.min(Math.max(orig.height, bottomEdge - topEdge), desired);
        const extra = Math.max(0, height - orig.height);
        let above = Math.max(0, orig.top - topEdge),
          below = Math.max(0, bottomEdge - orig.bottom);
        for (const sib of col.querySelectorAll(".gcal-event-block,.gcal-busy-block")) {
          if (sib === anchor) continue;
          const q = sib.getBoundingClientRect();
          if (q.right <= left || q.left >= left + width) continue;
          if (q.top >= orig.bottom - 3) below = Math.min(below, Math.max(0, q.top - orig.bottom - 2));
          if (q.bottom <= orig.top + 3) above = Math.min(above, Math.max(0, orig.top - q.bottom - 2));
        }
        let shift = below >= extra ? 0 : above >= extra ? extra : Math.min(extra, above);
        let top = Math.max(topEdge, Math.min(bottomEdge - height, orig.top - shift));
        // Keep original pointer region inside the expanded rectangle; if no free space, overlap visually only.
        if (orig.bottom > top + height) top = Math.min(orig.top, orig.bottom - height);
        const baseTop = anchor.offsetTop,
          baseLeft = anchor.offsetLeft;
        anchor.style.setProperty("--cp-v11-top", baseTop + top - orig.top + "px");
        anchor.style.setProperty("--cp-v11-left", baseLeft + left - orig.left + "px");
        anchor.style.setProperty("--cp-v11-width", width + "px");
        anchor.style.setProperty("--cp-v11-height", height + "px");
        anchor.classList.remove("cp-v11-returning");
        expanded = true;
        anchor.classList.add("cp-v11-expanded");
        const dock = document.querySelector(".cp-v16-calendar .gcal-rail-drawer");
        if (dock) {
          observer = new MutationObserver(() => {
            if (cpV10RightOpen()) close(false);
          });
          observer.observe(dock, {
            attributes: true,
            attributeFilter: ["class", "aria-hidden"]
          });
        }
      }, 120);
    }
    function leave() {
      close();
    }
    function focusout(ev) {
      if (!anchor.contains(ev.relatedTarget)) close();
    }
    function pointer(ev) {
      if (!anchor.contains(ev.target) || ev.target.closest(".grid-resize") || ev.buttons === 2) close(false);
    }
    function escape(ev) {
      if (ev.key === "Escape") close(false);
    }
    anchor.addEventListener("mouseenter", show);
    anchor.addEventListener("mouseleave", leave);
    anchor.addEventListener("focusin", show);
    anchor.addEventListener("focusout", focusout);
    document.addEventListener("pointerdown", pointer, true);
    window.addEventListener("scroll", leave, true);
    window.addEventListener("resize", leave);
    window.addEventListener("keydown", escape);
    return () => {
      clearTimeout(timer);
      clearTimeout(returnTimer);
      observer?.disconnect();
      anchor.classList.remove("cp-v11-expanded", "cp-v11-returning");
      vars.forEach(x => anchor.style.removeProperty(x));
      anchor.removeEventListener("mouseenter", show);
      anchor.removeEventListener("mouseleave", leave);
      anchor.removeEventListener("focusin", show);
      anchor.removeEventListener("focusout", focusout);
      document.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("scroll", leave, true);
      window.removeEventListener("resize", leave);
      window.removeEventListener("keydown", escape);
    };
  }, [block.block_id, block.title, block.start_minute, block.end_minute, rows.length, limit]);
  return (0, runtime.jsx)("span", {
    ref: marker,
    className: "cp-v9-peek-marker",
    "aria-hidden": true
  });
}
export function CalendarCardContents({
  block,
  height,
  draft,
  onSegment,
  onEdit,
  onMenu,
  source,
  fmt: f,
  displayStart: r = 0,
  displayEnd: l = 24
}) {
  const t = useNavigate(),
    pe = {
      ...block,
      cpPlanTitle: source
    },
    ht = !!onEdit;
  const ba = block.segments?.length ? [...block.segments].sort((a, b) => a.start_minute - b.start_minute || a.end_minute - b.end_minute) : [{
    ...block,
    mode: 'study'
  }];
  const cpVisibleRows = ba.filter(x => x.end_minute > r * 60 && x.start_minute < l * 60),
    cpLimit = cpV9Visible(cpVisibleRows, height, !!source);
  if (draft) return cpV9Group({
    block,
    fmt: f,
    rows: cpVisibleRows,
    limit: cpLimit,
    editing: true
  });
  return runtime.jsxs(runtime.Fragment, {
    children: [(0, runtime.jsxs)("div", {
      className: "gcal-event-head",
      children: [(0, runtime.jsxs)("div", {
        className: "gcal-event-head-row",
        children: [(0, runtime.jsxs)("span", {
          className: "gcal-event-title",
          children: [pe.locked ? <Lock size={12} /> : null, (0, runtime.jsx)(ModeIcon, {
            mode: ba[0]?.mode
          }), (0, runtime.jsx)("span", {
            className: "cp-v5-main-name",
            title: pe.title,
            children: pe.title
          })]
        }), ht && (0, runtime.jsx)(CardTools, {
          edit: pe.locked ? null : onEdit,
          menu: onMenu
        })]
      }), (0, runtime.jsxs)("span", {
        className: "gcal-event-time",
        title: f(pe.start_minute) + " – " + f(pe.end_minute),
        children: (0, runtime.jsx)(CPV9Range, {
          fmt: f,
          start: pe.start_minute,
          end: pe.end_minute
        })
      }), pe.cpPlanTitle && (0, runtime.jsx)("button", {
        type: "button",
        className: "cp-source-badge cp-plan-open",
        title: "Open " + pe.cpPlanTitle,
        onClick: ev => {
          ev.stopPropagation();
          t("/companion/plan/" + encodeURIComponent(pe.plan_id));
        },
        children: pe.cpPlanTitle + " ↗"
      })]
    }), (0, runtime.jsx)("div", {
      className: "gcal-seg-list",
      style: ba.length === 1 && (pe.original || pe).segments?.length === 1 && (ba[0].title || pe.title) === pe.title && ba[0].start_minute === pe.start_minute && ba[0].end_minute === pe.end_minute ? {
        display: "none"
      } : void 0,
      children: cpVisibleRows.map((Xe, cpIndex) => {
        let hn = Math.max(1, Math.min(l * 60, Xe.end_minute) - Math.max(r * 60, Xe.start_minute)),
          Mn = Xe.mode === "mock";
        return (0, runtime.jsxs)("div", {
          "data-clip": Xe.segment_id,
          "data-cp-hover-extra": cpIndex >= cpLimit ? "true" : void 0,
          "data-mood": Xe.mode,
          tabIndex: 0,
          role: "button",
          onKeyDown: Aa => {
            if (["Enter", " "].includes(Aa.key)) {
              Aa.preventDefault();
              Aa.stopPropagation();
              onSegment(Aa, Xe);
            }
          },
          className: `gcal-seg-chip${Mn ? " mock" : ""}`,
          style: {
            flex: `${hn} 1 0%`
          },
          onClick: Aa => onSegment(Aa, Xe),
          title: `${Xe.title || pe.title} (${f(Xe.start_minute)} \u2013 ${f(Xe.end_minute)})`,
          children: [(0, runtime.jsx)(ModeIcon, {
            mode: Xe.mode
          }), (0, runtime.jsxs)("div", {
            className: "cp-v6-activity-text",
            children: [(0, runtime.jsx)("div", {
              className: "gcal-seg-chip-title",
              title: Xe.title || pe.title,
              children: Xe.title || pe.title
            }), (0, runtime.jsx)("span", {
              className: "gcal-seg-chip-time",
              title: f(Xe.start_minute) + " – " + f(Xe.end_minute),
              children: (0, runtime.jsx)(CPV9Range, {
                fmt: f,
                start: Xe.start_minute,
                end: Xe.end_minute
              })
            })]
          })]
        }, Xe.segment_id || Xe.position);
      })
    }), cpLimit < cpVisibleRows.length && !(cpVisibleRows.length === 1 && cpVisibleRows[0].title === pe.title && cpVisibleRows[0].start_minute === pe.start_minute && cpVisibleRows[0].end_minute === pe.end_minute) && (0, runtime.jsx)("small", {
      className: "cp-v9-more",
      children: "+" + (cpVisibleRows.length - cpLimit) + " more"
    }), (0, runtime.jsx)("small", {
      className: "cp-v9-narrow-more",
      children: cpVisibleRows.length + " activities"
    }), (0, runtime.jsx)(CPV9Peek, {
      block: pe,
      fmt: f,
      rows: ba,
      limit: cpLimit
    })]
  });
}
