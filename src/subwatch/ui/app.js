// subwatch UI. One module, no dependencies. Icons are Lucide paths (ISC license), 24px, stroke 1.75.

const ICONS = {
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  sms: '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/>',
  link: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  undo: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>',
  chevR: '<path d="m9 18 6-6-6-6"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.82 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
};
const SOURCE = { email: ["mail", "Gmail"], sms: ["sms", "Bank SMS"] };
const STAMP_MS = 260;

const inrFormat = new Intl.NumberFormat("en-IN");
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE_OUT = "cubic-bezier(.16,1,.3,1)";
const EASE_IN_OUT = "cubic-bezier(.65,0,.35,1)";
// durations come from the CSS tokens so the two files can't drift
const ms = (token, fallback) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token)) || fallback;
const T = { fast: () => ms("--t-fast", 120), med: () => ms("--t-med", 220), slow: () => ms("--t-slow", 420) };

// Web Animations helper: transform and opacity only, will-change only while it runs.
function play(el, frames, duration, { easing = EASE_OUT, hold = false } = {}) {
  if (!el || reduced() || !el.animate) return Promise.resolve();
  el.style.willChange = "transform, opacity";
  const a = el.animate(frames, { duration, easing, fill: hold ? "forwards" : "none" });
  const done = () => {
    el.style.willChange = "";
  };
  // the timeout keeps the UI moving if the page is hidden and the animation never advances
  return Promise.race([a.finished.catch(() => {}), new Promise((r) => setTimeout(r, duration + 80))]).then(done);
}

function toast(text) {
  let host = document.getElementById("toasts");
  if (!host) host = document.body.appendChild(h("div", { id: "toasts", class: "toasts", role: "status", "aria-live": "polite" }));
  const el = h("div", { class: "toast" }, text);
  host.append(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), reduced() ? 0 : T.fast());
  }, 3200);
}

// Tween a ₹ amount in place over --t-slow.
function tween(el, from, to) {
  if (reduced() || from === to) return;
  const dur = T.slow(), t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    const eased = 1 - Math.pow(1 - k, 3);
    el.textContent = inr(Math.round((from + (to - from) * eased) / 100) * 100);
    if (k < 1) requestAnimationFrame(step);
    else el.textContent = inr(to);
  };
  requestAnimationFrame(step);
}

const state = {
  snap: null,
  token: null,
  filter: "",
  open: null, // key of the row whose cancel panel is showing
  busy: null,
  rowError: {},
  staticMode: false,
  nums: {}, // last shown value per animated number
};

// ---------------------------------------------------------------- helpers

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", `ico ico-${name}`);
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name]; // constants above, never user data
  return svg;
}

// paise -> "₹1,23,456"; converted USD amounts are approximate and round to the rupee.
function inr(paise, approx = false) {
  const neg = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  if (approx) return `${neg}≈₹${inrFormat.format(Math.round(abs / 100))}`;
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  return `${neg}₹${inrFormat.format(rupees)}${p ? "." + String(p).padStart(2, "0") : ""}`;
}

const parse = (iso) => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
function shortDate(iso, todayIso) {
  const d = parse(iso);
  const month = d.toLocaleDateString("en-IN", { month: "short" });
  return `${d.getDate()} ${month}` + (d.getFullYear() !== parse(todayIso).getFullYear() ? ` ${d.getFullYear()}` : "");
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const bold = (text, tone) => h("b", { class: tone }, text);
const money = (role, paise, tone) => h("b", { class: tone, "data-num": role, "data-val": paise }, inr(paise));

// Status categories: one shape and colour each, used by the strip stamps, the ledger tags and the row marker.
function rowCat(r) {
  if (r.alert) return "loss";
  if (r.cancelled || r.state === "ended") return "gain";
  if (r.state === "trial") return "trial";
  if (r.state === "stopped") return "bill";
  if (r.tone === "loss") return "loss";
  if (r.usage === "unknown") return "review";
  return r.category === "service" ? "active" : "bill";
}
function calCat(c) {
  if (c.kind === "credits") return "loss";
  if (c.state === "trial") return "trial";
  if (c.loss) return "loss";
  if (c.usage === "unknown") return "review";
  return c.category === "service" ? "active" : "bill";
}

// ---------------------------------------------------------------- data

async function api(path, body) {
  let res;
  try {
    res = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: { "X-Token": state.token || "", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw { kind: "offline" };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) throw { kind: res.status === 403 ? "token" : "server", message: data?.error };
  return data;
}

function readToken() {
  const m = location.hash.match(/t=([\w-]+)/);
  try {
    if (m) sessionStorage.setItem("subwatch-token", m[1]);
    state.token = m ? m[1] : sessionStorage.getItem("subwatch-token");
  } catch {
    state.token = m ? m[1] : null;
  }
  if (m) history.replaceState(null, "", location.pathname + location.search);
}

async function load() {
  const animate = !!state.snap || !!document.querySelector(".card");
  const embedded = document.getElementById("subwatch-data");
  if (embedded) {
    state.staticMode = true;
    state.snap = JSON.parse(embedded.textContent);
    return swap(render, false);
  }
  try {
    state.snap = await api("/api/state");
    swap(render, animate);
  } catch (e) {
    swap(() => renderError(e), animate);
  }
}

// Big swaps (loading -> data, empty -> data, reload) cross-fade through the View Transitions API.
function swap(fn, animate = true) {
  if (animate && !reduced() && document.startViewTransition) document.startViewTransition(fn);
  else fn();
}

async function decide(row, choice) {
  state.busy = row.key;
  delete state.rowError[row.key];
  renderRows();
  try {
    const next = await api("/api/decision", { key: row.key, choice });
    state.busy = null;
    if (choice === "cancel") {
      state.open = null;
      await stampRow(row.key);
    }
    state.snap = next;
    render();
    focusRow(row.key);
    toast(
      choice === "cancel"
        ? `Cancelling ${row.name} saves ${inr(row.yearly, row.approx)} a year.`
        : choice === "keep"
          ? `Kept ${row.name}.`
          : `Cancel undone for ${row.name}.`,
    );
  } catch (e) {
    state.busy = null;
    state.rowError[row.key] =
      e.kind === "offline" ? "subwatch ui isn't running any more. Start it again with `subwatch ui`." : e.message || "Could not save that.";
    renderRows();
  }
}

// The authored moment: the stamp lands, then the sentence at the top catches up.
async function stampRow(key) {
  const cell = document.querySelector(`.row[data-key="${CSS.escape(key)}"] .c-act`);
  if (!cell) return;
  cell.replaceChildren(h("span", { class: "stamp gain land" }, "Cancelled"));
  if (!reduced()) await new Promise((r) => setTimeout(r, STAMP_MS));
}

// ---------------------------------------------------------------- rendering

function sentence(s) {
  const out = [];
  const saving = () => [
    "Cancelling ",
    bold(s.cancelled_name || String(s.cancelled), "gain"),
    " saves ",
    money("saving", s.cancelled_yearly, "gain"),
    " a year.",
  ];
  if (!s.paying && !s.trials_soon && s.cancelled) return ["Nothing is being charged now. ", ...saving()];
  if (!s.paying && !s.trials_soon) return ["No subscriptions found in what you imported."];
  out.push("You're paying ", money("monthly", s.monthly), " a month for ", bold(plural(s.paying, "thing", "things")), ". ");
  if (s.trials_soon) {
    out.push(bold(plural(s.trials_soon, "trial", "trials")), s.trials_soon === 1 ? " turns paid this week. " : " turn paid this week. ");
  }
  if (s.wasted) out.push(money("wasted", s.wasted, "loss"), " already went on things you'd stopped using. ");
  if (s.alerts) out.push(bold(String(s.alerts), "loss"), s.alerts === 1 ? " was charged after you cancelled it. " : " were charged after you cancelled them. ");
  if (s.cancelled) out.push(...saving());
  return out;
}

function tweenSentence() {
  for (const el of document.querySelectorAll(".sentence [data-num]")) {
    const role = el.dataset.num, val = +el.dataset.val, prev = state.nums[role];
    if (prev != null && prev !== val) {
      el.textContent = inr(prev);
      tween(el, prev, val);
    }
    state.nums[role] = val;
  }
}

function strip(snap) {
  const today = parse(snap.today);
  const byDay = {};
  for (const c of snap.calendar) (byDay[c.date] ||= []).push(c);
  const wk = new Intl.DateTimeFormat("en-IN", { weekday: "short" });
  const mo = new Intl.DateTimeFormat("en-IN", { month: "short" });
  const cols = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const label = i === 0 ? "Today" : wk.format(d);
    const num = i === 0 || d.getDate() === 1 ? `${d.getDate()} ${mo.format(d)}` : String(d.getDate());
    const chips = (byDay[iso] || []).map((c) => {
      const tag = c.kind === "trial" ? "Trial ends" : c.kind === "credits" ? "Credits expire" : null;
      const text = `${c.name}, ${inr(c.amount, c.approx)}${tag ? ", " + tag.toLowerCase() : ""}`;
      return h(
        "li",
        {},
        h(
          "button",
          { class: "chip cat-" + calCat(c), type: "button", "data-key": c.key, title: text, "aria-label": text, onclick: () => c.key && focusRow(c.key, true) },
          h("span", { class: "nm" }, c.name),
          tag && h("span", { class: "tag" }, tag),
          h("span", { class: "money" }, inr(c.amount, c.approx)),
        ),
      );
    });
    cols.push(
      h(
        "li",
        { class: "day" + (i === 0 ? " today" : "") + (d.getDate() === 1 && i ? " first" : "") },
        h("div", { class: "day-h" }, h("span", {}, label), h("strong", { class: "num" }, num)),
        chips.length ? h("ul", { class: "chips" }, chips) : null,
      ),
    );
  }
  const none = snap.calendar.length === 0;
  const scroller = h("div", { class: "strip-scroll", tabindex: "0", role: "region", "aria-label": "Next 30 days, scrolls sideways" }, h("ol", { class: "days" }, cols));
  const go = (dir) => scroller.scrollBy({ left: dir * 92 * 7, behavior: reduced() ? "auto" : "smooth" });
  const prev = h("button", { class: "btn btn-icon", type: "button", "aria-label": "Earlier days", onclick: () => go(-1) }, icon("chevL"));
  const next = h("button", { class: "btn btn-icon", type: "button", "aria-label": "Later days", onclick: () => go(1) }, icon("chevR"));
  const edges = () => {
    prev.disabled = scroller.scrollLeft < 4;
    next.disabled = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 4;
  };
  scroller.addEventListener("scroll", () => requestAnimationFrame(edges), { passive: true });
  requestAnimationFrame(edges);
  return h(
    "section",
    { class: "block block-strip reveal", "aria-labelledby": "strip-h" },
    h("div", { class: "section-head" }, h("h2", { id: "strip-h" }, "Next 30 days"), none ? h("p", { class: "note" }, "Nothing is due in the next 30 days.") : h("div", { class: "strip-nav" }, prev, next)),
    scroller,
  );
}

function sourceIcons(row) {
  if (!row.sources.length) return h("span", { class: "c-src" });
  return h(
    "span",
    { class: "c-src" },
    row.sources.map((s) => {
      const [ic, label] = SOURCE[s] || ["mail", s];
      return h("span", { class: "src src-" + s, title: label }, icon(ic), h("span", { class: "vh" }, label));
    }),
  );
}

function actions(row) {
  const live = !state.staticMode;
  const off = !live || state.busy === row.key;
  if (row.cancelled) {
    return [
      h("span", { class: "stamp gain" }, "Cancelled"),
      row.state === "cancelling" && h("button", { class: "btn btn-quiet", type: "button", disabled: off, onclick: () => decide(row, "clear") }, icon("undo"), "Undo"),
    ];
  }
  if (row.category !== "service" || !["active", "trial"].includes(row.state)) return [];
  return [
    h("button", { class: "btn" + (state.busy === row.key ? " busy" : ""), type: "button", disabled: off || row.kept, onclick: () => decide(row, "keep") }, state.busy === row.key && h("span", { class: "spin", "aria-hidden": "true" }), row.kept ? "Kept" : "Keep"),
    h("button", { class: "btn", type: "button", "aria-expanded": String(state.open === row.key), disabled: off, onclick: () => togglePanel(row.key) }, "Cancel"),
  ];
}

function panel(row) {
  const busy = state.busy === row.key;
  return h(
    "div",
    { class: "panel", role: "group", "aria-label": `Cancel ${row.name}` },
    h("h3", {}, `Cancel ${row.name}`),
    h("ol", {}, row.steps.map((t) => h("li", {}, t))),
    h(
      "div",
      { class: "actions" },
      row.link && h("a", { class: "btn", href: row.link, target: "_blank", rel: "noopener noreferrer" }, "Open manage page", icon("link")),
      h("button", { class: "btn btn-solid" + (busy ? " busy" : ""), type: "button", "data-confirm": "", "aria-busy": busy ? "true" : null, disabled: busy, onclick: () => decide(row, "cancel") }, busy && h("span", { class: "spin", "aria-hidden": "true" }), "Confirm cancel"),
      h("button", { class: "btn btn-quiet", type: "button", onclick: () => togglePanel(row.key) }, "Not now"),
    ),
  );
}

function ledgerRow(row, snapToday) {
  const cat = rowCat(row);
  const err = state.rowError[row.key];
  return h(
    "li",
    {
      class: "row cat-" + cat + (cat === "loss" ? " is-loss" : "") + (row.cancelled ? " is-cancelled" : ""),
      "data-key": row.key,
      tabindex: "-1",
      onkeydown: rowKey(row),
    },
    h("div", { class: "c-name" }, h("span", { class: "mk", "aria-hidden": "true" }), h("span", { class: "t" }, row.name), row.kind !== "sub" && h("span", { class: "kind cat-trial" }, row.kind === "trial" ? "Trial" : "AutoPay")),
    h("div", { class: "c-meta" }, sourceIcons(row), h("span", { class: "c-cad" }, row.cadence), row.last_charge && h("span", { class: "c-last num" }, shortDate(row.last_charge, snapToday))),
    h("div", { class: "c-amt money", "aria-label": "Amount" }, row.amount ? inr(row.amount, row.approx) : "needs a price"),
    h("div", { class: "c-year money" }, row.amount ? inr(row.yearly, row.approx) : "-"),
    h("div", { class: "c-status" }, h("span", { class: "st" }, row.cancelled && !row.alert ? (row.state === "ended" ? `Cancelled, ${inr(row.saved)} saved` : "Cancelled, watching for a charge") : cat === "review" ? "No usage: review" : row.status)),
    h("div", { class: "c-act" }, actions(row)),
    state.open === row.key && !row.cancelled ? panel(row) : null,
    err && h("p", { class: "err", role: "alert" }, err),
  );
}

function rowKey(row) {
  return (e) => {
    if (e.target !== e.currentTarget) {
      if (e.key === "Escape" && state.open === row.key) {
        e.preventDefault();
        togglePanel(row.key);
      }
      return;
    }
    if (e.key === "Enter" && !state.staticMode && row.category === "service" && ["active", "trial"].includes(row.state) && !row.cancelled) {
      e.preventDefault();
      togglePanel(row.key);
    }
  };
}

function togglePanel(key) {
  const closing = state.open === key;
  const apply = () => {
    state.open = closing ? null : key;
    renderRows();
    syncFocus();
    const row = rowEl(key);
    if (closing) return row?.focus();
    play(row?.querySelector(".panel"), [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], T.med());
    row?.querySelector("[data-confirm]")?.focus();
  };
  const panelEl = closing && rowEl(key)?.querySelector(".panel");
  if (panelEl && !reduced()) {
    // leaves faster than it arrives
    play(panelEl, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-4px)" }], T.fast(), { hold: true }).then(apply);
  } else apply();
}

const rowEl = (key) => document.querySelector(`.row[data-key="${CSS.escape(key)}"]`);
function focusRow(key, scroll = false) {
  const el = rowEl(key);
  if (!el) return;
  el.focus({ preventScroll: !scroll });
  if (scroll) el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
}

function visible(rows) {
  const q = state.filter.trim().toLowerCase();
  return q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;
}

let rowsToken = 0;
// Filter changes: leaving rows fade out, the rest slide into place (FLIP), new rows fade in.
async function updateRows() {
  const token = ++rowsToken;
  const host = document.getElementById("rows");
  if (!host || reduced() || !host.querySelector(".row")) return renderRows();
  const g = state.snap.groups;
  const want = new Set([...g.ledger, ...g.commitments, ...g.ended].filter((r) => visible([r]).length).map((r) => r.key));
  const live = [...host.querySelectorAll(".row")];
  const leaving = live.filter((el) => !want.has(el.dataset.key));
  const before = new Map(live.map((el) => [el.dataset.key, el.getBoundingClientRect().top]));
  if (leaving.length) {
    await Promise.all(leaving.map((el) => play(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(-8px)" }], T.fast(), { hold: true })));
    if (token !== rowsToken) return;
  }
  renderRows();
  const after = [...host.querySelectorAll(".row")].map((el) => [el, before.get(el.dataset.key), el.getBoundingClientRect().top]);
  for (const [el, was, now] of after) {
    if (was == null) play(el, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], T.med());
    else if (Math.abs(was - now) > 1) play(el, [{ transform: `translateY(${was - now}px)` }, { transform: "none" }], T.med(), { easing: EASE_IN_OUT });
  }
}

function renderRows() {
  const host = document.getElementById("rows");
  if (!host || !state.snap) return;
  const g = state.snap.groups;
  const today = state.snap.today;
  const keep = document.activeElement?.closest?.(".row")?.dataset.key;
  const list = (rows, empty) => {
    const v = visible(rows);
    if (!v.length) return h("p", { class: "empty-row" }, empty);
    return h("ul", { class: "ledger" }, v.map((r) => ledgerRow(r, today)));
  };
  const none = state.filter ? `No subscription matches "${state.filter}".` : "Nothing detected as a subscription yet.";
  const parts = [list(g.ledger, none)];
  if (g.commitments.length) {
    parts.push(
      h("h3", { class: "group-h" }, "Commitments", h("small", {}, `${inr(state.snap.summary.commitments_monthly)} a month: EMI, SIP, rent, insurance. Kept apart from the total above.`)),
      list(g.commitments, "No commitment matches."),
    );
  }
  if (g.ended.length) {
    parts.push(h("details", { class: "fold" }, h("summary", {}, "Ended or stopped", h("small", {}, String(g.ended.length))), list(g.ended, "None match.")));
  }
  host.replaceChildren(...parts);
  if (keep && rowEl(keep) && document.activeElement === document.body) rowEl(keep).focus({ preventScroll: true });
}

function render() {
  const snap = state.snap;
  const app = document.getElementById("app");
  app.setAttribute("aria-busy", "false");
  if (snap.empty) return renderEmpty(app);
  const s = snap.summary;
  const note = state.staticMode
    ? h("p", { class: "note" }, "This is a demo on synthetic data, so Keep and Cancel are off here. Run ", h("code", {}, "subwatch ui"), " to use them on your own data.")
    : h("p", { class: "note" }, "Cancel opens the steps. Nothing is cancelled with the service for you.");
  const filter = h(
    "label",
    { class: "filter" },
    h("span", { class: "vh" }, "Filter subscriptions"),
    icon("search"),
    h("input", {
      id: "filter",
      type: "search",
      placeholder: "Filter, press /",
      autocomplete: "off",
      value: state.filter,
      onfocus: () => syncFocus(),
      onblur: () => setTimeout(syncFocus, 0),
      oninput: (e) => {
        state.filter = e.target.value;
        updateRows();
        syncFocus();
      },
      onkeydown: (e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          document.querySelector(".row")?.focus();
        } else if (e.key === "Escape" && state.filter) {
          state.filter = e.target.value = "";
          updateRows();
          syncFocus();
        }
      },
    }),
  );
  app.replaceChildren(
    h(
      "header",
      { class: "top" },
      h(
        "div",
        { class: "top-in" },
        h("span", { class: "mark" }, "subwatch"),
        h(
          "div",
          { class: "top-end" },
          h("span", {}, `As of ${shortDate(snap.today, "1900-01-01")}`),
          !state.staticMode && h("button", { class: "btn btn-quiet", type: "button", onclick: load }, icon("refresh"), "Reload"),
          helpButton(),
        ),
      ),
    ),
    h(
      "main",
      { class: "wrap" },
      snap.demo && demoBar(),
      (snap.demo || state.staticMode) && hero(state.staticMode ? "static" : "demo"),
      h("section", { class: "block block-summary reveal", "aria-labelledby": "sum-h" }, h("div", { class: "section-head" }, h("h2", { id: "sum-h" }, "Summary")), h("h1", { class: "sentence" }, sentence(s))),
      strip(snap),
      h(
        "section",
        { class: "block block-ledger ledger-wrap reveal", id: "ledger", "aria-labelledby": "ledger-h" },
        h("div", { class: "section-head" }, h("h2", { id: "ledger-h" }, "Ledger, by cost per year"), filter),
        note,
        h(
          "div",
          { class: "ledger-head", "aria-hidden": "true" },
          ...["Name", "Via", "Every", "Last", "Amount", "Per year", "Status", ""].map((t, i) => h("span", { class: [4, 5].includes(i) ? "r" : "" }, t)),
        ),
        h("div", { id: "rows" }),
      ),
    ),
  );
  renderRows();
  tweenSentence();
  setupReveal();
  onScroll();
  syncFocus();
  maybeStartTour();
}

// Browsers without scroll-driven animations get a class-only IntersectionObserver reveal.
// Content stays visible unless both JS and the observer are there.
function setupReveal() {
  if (CSS.supports("animation-timeline: view()") || !("IntersectionObserver" in window) || reduced()) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) (e.target.classList.add("in"), io.unobserve(e.target));
    },
    { threshold: 0.05 },
  );
  for (const el of document.querySelectorAll(".reveal")) {
    if (el.getBoundingClientRect().top < innerHeight) continue;
    el.classList.add("js-reveal");
    io.observe(el);
  }
}

function commandBlock(text) {
  const btn = h("button", { class: "btn btn-quiet", type: "button", "aria-label": `Copy ${text}` }, icon("copy"), "Copy");
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      btn.lastChild.textContent = "Copied";
    } catch {
      btn.lastChild.textContent = "Select and copy";
    }
  });
  return h("div", { class: "cmd" }, h("code", {}, text), btn);
}

function shell(...inner) {
  const app = document.getElementById("app");
  app.setAttribute("aria-busy", "false");
  app.replaceChildren(h("header", { class: "top" }, h("div", { class: "top-in" }, h("span", { class: "mark" }, "subwatch"), helpButton())), h("main", { class: "wrap" }, ...inner));
}

function renderEmpty() {
  shell(
    hero("empty"),
    h(
      "section",
      { class: "card" },
      h("h1", {}, "Nothing imported yet"),
      h("p", {}, "subwatch reads your exports on this machine. Import your Gmail history (Google Takeout, Mail only) and your bank SMS (SMS Backup & Restore, XML or CSV), then reload."),
      commandBlock('subwatch scan "All mail Including Spam and Trash.mbox"'),
      commandBlock("subwatch scan path/to/sms-backup-folder"),
      h("p", {}, "Or look around first on made-up data. Nothing you do there is saved."),
      h("div", { class: "actions" }, h("button", { class: "btn btn-solid", type: "button", onclick: startDemo }, "Try it with demo data"), h("button", { class: "btn", type: "button", onclick: load }, icon("refresh"), "Reload")),
    ),
  );
  maybeStartTour();
}

function renderError(e) {
  const text = {
    offline: ["subwatch isn't running", "The page can't reach the local server. Start it again with `subwatch ui` and use the link it prints."],
    token: ["This link has no valid token", "Each run of `subwatch ui` makes a new link. Run it again and open the link it prints, not an old tab."],
    server: ["subwatch couldn't read your data", `${e.message || "The server returned an error."} If events.jsonl in your .subwatch folder is damaged, rescan with \`subwatch scan\`.`],
  }[e.kind || "server"];
  shell(h("section", { class: "card", role: "alert" }, h("h1", {}, text[0]), h("p", {}, text[1]), h("button", { class: "btn btn-solid", type: "button", onclick: load }, icon("refresh"), "Try again")));
}

// ---------------------------------------------------------------- demo data

async function startDemo() {
  try {
    state.snap = await api("/api/demo", {});
    state.nums = {};
    endTour(false);
    swap(render, true);
  } catch (e) {
    renderError(e);
  }
}

const helpButton = () =>
  h("button", { class: "btn btn-quiet btn-icon", type: "button", "aria-label": "How to use subwatch", title: "How to use", onclick: () => startTour(true) }, icon("help"));

// welcome hero: before anything is imported, in demo mode, and on the Pages demo
function hero(mode) {
  const line = {
    empty: "subwatch reads your Gmail export and bank SMS on this machine, finds every subscription and free trial, and tells you what each one costs a year.",
    demo: "This is made-up data. Look at what turns paid this week, then cancel something and watch the yearly saving change.",
    static: "A demo on made-up data. subwatch reads your Gmail export and bank SMS on your own machine and finds what is quietly charging you.",
  }[mode];
  const go = (sel) => () => document.querySelector(sel)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  const a = mode === "empty"
    ? h("button", { class: "btn btn-solid", type: "button", onclick: startDemo }, "Try it with demo data")
    : h("button", { class: "btn btn-solid", type: "button", onclick: go(".block-strip") }, "See the next 30 days");
  const b = mode === "demo"
    ? h("button", { class: "btn", type: "button", onclick: () => startTour(true, true) }, "Use my data")
    : h("button", { class: "btn", type: "button", onclick: () => startTour(true) }, "How it works");
  return h(
    "section",
    { class: "hero", "aria-labelledby": "hero-h" },
    h(
      "div",
      { class: "hero-copy" },
      h("h2", { class: "hero-mark", id: "hero-h" }, "Where is your ", h("em", {}, "₹"), " going?"),
      h("p", { class: "hero-line" }, line),
      h("div", { class: "hero-cta" }, a, b),
    ),
    h(
      "div",
      { class: "hero-art", "aria-hidden": "true" },
      h("div", { class: "hero-stamp" }, h("span", {}, "subwatch"), h("small", {}, "checked · every rupee")),
      h(
        "div",
        { class: "hero-tags" },
        h("span", { class: "ht ht-trial" }, "Trial ends Tue · ₹399"),
        h("span", { class: "ht ht-loss" }, "Unused 4 months · ₹649"),
        h("span", { class: "ht ht-gain" }, "Cancelled · ₹23,598 a year"),
      ),
    ),
  );
}

function demoBar() {
  return h(
    "div",
    { class: "demo-bar" },
    h("span", {}, "Demo data. Nothing here is yours. "),
    h("button", { class: "linkish", type: "button", onclick: () => startTour(true, true) }, "Use my data", icon("chevR")),
  );
}

// ---------------------------------------------------------------- focus mode

let activeEl = null;
function focusOn(el) {
  if (activeEl && activeEl !== el) activeEl.classList.remove("is-active");
  activeEl = el;
  el.classList.add("is-active");
  document.body.classList.add("focus-on");
}
function clearFocus() {
  activeEl?.classList.remove("is-active");
  activeEl = null;
  document.body.classList.remove("focus-on");
}
// One place decides what is being used: a tour step, an open cancel panel, or a search with text.
function syncFocus() {
  const filter = document.getElementById("filter");
  let el = null;
  if (tour.on && tour.block) el = tour.block;
  else if (state.open) el = rowEl(state.open)?.closest(".block");
  else if (filter && document.activeElement === filter && state.filter.trim()) el = filter.closest(".block");
  if (el) focusOn(el);
  else clearFocus();
}
// Clicking the dimmed area leaves focus mode (and ends a tour).
document.addEventListener(
  "click",
  (e) => {
    if (!document.body.classList.contains("focus-on")) return;
    if (!e.target.closest?.(".wrap > .block:not(.is-active)")) return;
    e.preventDefault();
    e.stopPropagation();
    if (tour.on) return endTour(true);
    if (state.open) togglePanel(state.open);
    document.activeElement?.blur?.();
    syncFocus();
  },
  true,
);

// ---------------------------------------------------------------- tour

const tour = { on: false, i: 0, steps: [], pop: null, target: null, block: null, opener: null };
const TOUR_KEY = "subwatch-tour";
const tourSeen = () => {
  try {
    return localStorage.getItem(TOUR_KEY) === "done";
  } catch {
    return false;
  }
};
const markSeen = () => {
  try {
    localStorage.setItem(TOUR_KEY, "done");
  } catch {}
};

function tourSteps() {
  const live = !state.staticMode;
  const first = document.querySelector(".row");
  const act = document.querySelector('.row .btn[aria-expanded]');
  return [
    { sel: ".sentence", title: "One sentence, your month", text: "What you pay each month, how many things it covers and which trials are about to turn paid. Red is money leaving. Green is a cancel that held." },
    { sel: ".strip-scroll", title: "The next 30 days", text: "A stamp lands on the day a charge or trial end is due. Red ones are the ones to deal with. Click a stamp to jump to its row." },
    { el: first, title: "The ledger", text: "Every subscription found, biggest yearly cost first. Via shows where it was seen: Gmail or bank SMS. Red amounts are unused or about to convert." },
    {
      el: act,
      title: "Cancel, with the steps",
      text: live
        ? "Cancel shows the manage link and the steps. Cancel with the service first, then confirm here so subwatch watches for a charge and counts the saving."
        : "Cancel shows the manage link and the steps. On this demo page the buttons are off. In the app they record your decision.",
    },
    { sel: "#filter", title: "Filter and keys", text: "Press / to filter by name. Arrow keys move between rows, Enter opens Cancel and Esc closes it." },
    { final: true, title: "Now your own data", text: "Import your exports, then open the dashboard:", cmds: ['subwatch scan "All mail Including Spam and Trash.mbox"', "subwatch scan path/to/sms-backup-folder", "subwatch ui"] },
  ]
    .map((st) => ({ ...st, target: st.final ? null : st.el || document.querySelector(st.sel) }))
    .filter((st) => st.final || st.target);
}

function maybeStartTour() {
  if (tour.on || tourSeen() || location.hash.includes("notour")) return;
  setTimeout(() => !tour.on && startTour(false), 500);
}

function startTour(fromHelp, toEnd = false) {
  if (tour.on) endTour(false);
  tour.opener = document.activeElement;
  tour.on = true;
  document.body.classList.add("tour-on");
  if (state.snap?.empty) {
    tour.steps = [{ final: true, offer: true, title: "Start with demo data?", text: "There is nothing to show yet. The demo is a made-up person's mail and SMS. Everything you do in it is thrown away when you close subwatch." }];
  } else tour.steps = tourSteps();
  tour.i = toEnd ? tour.steps.length - 1 : 0;
  tour.pop = h("div", { class: "tour-pop", role: "dialog", "aria-modal": "true", "aria-labelledby": "tour-t", "aria-describedby": "tour-d" });
  document.body.append(tour.pop);
  showStep();
}

function showStep() {
  const st = tour.steps[tour.i];
  tour.target?.classList.remove("tour-target");
  tour.target = st.target || null;
  tour.block = tour.target?.closest(".block") || null;
  tour.target?.classList.add("tour-target");
  const last = tour.i === tour.steps.length - 1;
  tour.pop.classList.toggle("center", !st.target);
  const dots = h("div", { class: "dots", "aria-hidden": "true" }, tour.steps.map((_, k) => h("span", { class: "dot" + (k === tour.i ? " on" : "") })));
  tour.pop.replaceChildren(
    h("h2", { id: "tour-t" }, st.title),
    h("p", { id: "tour-d" }, st.text),
    ...(st.cmds || []).map((c) => commandBlock(c)),
    h("div", { class: "tour-foot" }, dots, h("span", { class: "vh" }, `Step ${tour.i + 1} of ${tour.steps.length}`),
      h("div", { class: "actions" },
        st.offer ? null : h("button", { class: "btn btn-quiet", type: "button", onclick: () => endTour(true) }, "Skip"),
        tour.i > 0 && h("button", { class: "btn", type: "button", onclick: () => go(-1) }, "Back"),
        st.offer
          ? h("button", { class: "btn btn-solid", type: "button", "data-next": "", onclick: startDemo }, "Try demo data")
          : h("button", { class: "btn btn-solid", type: "button", "data-next": "", onclick: () => (last ? endTour(true) : go(1)) }, last ? "Done" : "Next"),
        st.offer && h("button", { class: "btn btn-quiet", type: "button", onclick: () => endTour(true) }, "Not now"),
      ),
    ),
  );
  syncFocus();
  if (tour.target) tour.target.scrollIntoView({ block: innerWidth < 700 ? "start" : "center", behavior: reduced() ? "auto" : "smooth" });
  placeTour();
  play(tour.pop, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], T.med());
  tour.pop.querySelector("[data-next]")?.focus({ preventScroll: true });
}

const go = (d) => {
  tour.i = Math.max(0, Math.min(tour.steps.length - 1, tour.i + d));
  showStep();
};

// Beside the target, never over it; a bottom sheet on narrow screens.
function placeTour() {
  const pop = tour.pop;
  if (!pop) return;
  pop.classList.toggle("sheet", innerWidth < 700);
  if (innerWidth < 700 || !tour.target) {
    pop.style.left = pop.style.top = "";
    return;
  }
  const r = tour.target.getBoundingClientRect();
  const w = pop.offsetWidth, h2 = pop.offsetHeight, m = 14, top0 = 72;
  const fits = (l, t) => l >= 8 && t >= top0 && l + w <= innerWidth - 8 && t + h2 <= innerHeight - 8;
  const clampL = Math.max(8, Math.min(r.left, innerWidth - w - 8));
  const options = [
    [clampL, r.bottom + m],
    [clampL, r.top - h2 - m],
    [r.right + m, Math.max(top0, r.top)],
    [r.left - w - m, Math.max(top0, r.top)],
  ];
  const [l, t] = options.find(([a, b]) => fits(a, b)) || [clampL, Math.max(top0, Math.min(innerHeight - h2 - 8, r.bottom + m))];
  pop.style.left = `${Math.round(l)}px`;
  pop.style.top = `${Math.round(t)}px`;
}

let placing = false;
const replace = () => tour.on && !placing && ((placing = true), requestAnimationFrame(() => ((placing = false), placeTour())));
addEventListener("resize", replace);
addEventListener("scroll", replace, { passive: true });

function endTour(remember) {
  if (!tour.on) return;
  tour.on = false;
  tour.target?.classList.remove("tour-target");
  tour.target = tour.block = null;
  tour.pop?.remove();
  tour.pop = null;
  document.body.classList.remove("tour-on");
  if (remember) markSeen();
  syncFocus();
  const back = tour.opener && document.contains(tour.opener) ? tour.opener : document.querySelector(".top .btn");
  back?.focus?.({ preventScroll: true });
}

document.addEventListener("keydown", (e) => {
  if (!tour.on) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    endTour(true);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    if (tour.i < tour.steps.length - 1) go(1);
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    go(-1);
  } else if (e.key === "Tab") {
    const f = [...tour.pop.querySelectorAll("button")];
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) (e.preventDefault(), f.at(-1).focus());
    else if (!e.shiftKey && i === f.length - 1) (e.preventDefault(), f[0].focus());
  }
}, true);

// ---------------------------------------------------------------- physical hover

// Tilt and a light sheen follow the pointer on stamps and rows. Fine pointers only, never on prose.
const physQuery = matchMedia("(hover: hover) and (pointer: fine)");
const setPhys = () => document.documentElement.classList.toggle("phys", physQuery.matches && !reduced());
setPhys();
physQuery.addEventListener?.("change", setPhys);
let pending = null, queued = false;
document.addEventListener(
  "pointermove",
  (e) => {
    if (!document.documentElement.classList.contains("phys")) return;
    pending = e;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      const ev = pending;
      queued = false;
      const el = ev.target.closest?.(".chip, .row");
      if (el) {
        const r = el.getBoundingClientRect();
        const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
        const max = el.classList.contains("chip") ? 2 : 0.35;
        el.style.setProperty("--mx", `${Math.round(x * 100)}%`);
        el.style.setProperty("--my", `${Math.round(y * 100)}%`);
        el.style.setProperty("--rx", `${((0.5 - y) * 2 * max).toFixed(2)}deg`);
        el.style.setProperty("--ry", `${((x - 0.5) * 2 * max).toFixed(2)}deg`);
      }
      const btn = ev.target.closest?.(".btn:not(:disabled)");
      if (btn) {
        const r = btn.getBoundingClientRect();
        const pull = (v, size) => Math.max(-3, Math.min(3, ((v - size / 2) / size) * 6));
        btn.style.setProperty("--bx", `${pull(ev.clientX - r.left, r.width).toFixed(1)}px`);
        btn.style.setProperty("--by", `${pull(ev.clientY - r.top, r.height).toFixed(1)}px`);
      }
    });
  },
  { passive: true },
);
// Released buttons spring back.
document.addEventListener("pointerup", (e) => {
  const btn = e.target.closest?.(".btn");
  if (!btn) return;
  btn.classList.add("spring");
  setTimeout(() => btn.classList.remove("spring"), 450);
});

// ---------------------------------------------------------------- keyboard

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.defaultPrevented && document.body.classList.contains("focus-on") && !tour.on) {
    if (state.open) togglePanel(state.open);
    document.activeElement?.blur?.();
    syncFocus();
  }
  const typing = e.target.matches?.("input, textarea, select");
  if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
    const f = document.getElementById("filter");
    if (f) {
      e.preventDefault();
      f.focus();
    }
    return;
  }
  const row = e.target.closest?.(".row");
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && row && e.target === row) {
    e.preventDefault();
    const rows = [...document.querySelectorAll(".row")];
    const next = rows[rows.indexOf(row) + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) next.focus();
    else if (e.key === "ArrowUp") document.getElementById("filter")?.focus();
  }
});

// Sticky header gets a hairline once the page has scrolled past 8px. Passive and rAF-throttled.
let ticking = false;
function onScroll() {
  ticking = false;
  document.querySelector(".top")?.classList.toggle("scrolled", scrollY > 8);
}
addEventListener("scroll", () => ticking || ((ticking = true), requestAnimationFrame(onScroll)), { passive: true });

// A ledger row and its stamp on the 30-day strip light up together.
if (matchMedia("(hover: hover)").matches) {
  const link = (e, on) => {
    const key = e.target.closest?.(".row, .chip[data-key]")?.dataset.key;
    if (!key) return;
    for (const el of document.querySelectorAll(".row, .chip[data-key]")) if (el.dataset.key === key) el.classList.toggle("hl", on);
  };
  document.addEventListener("mouseover", (e) => link(e, true));
  document.addEventListener("mouseout", (e) => link(e, false));
}

readToken();
load();
