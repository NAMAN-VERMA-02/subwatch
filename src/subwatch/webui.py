"""The web UI. `subwatch ui` serves it on localhost; `report --html` and `demo` inline the same
files into one page, so the live app and the GitHub Pages demo share a design."""

from __future__ import annotations

import base64
import json
import os
import re
import secrets
import shutil
import tempfile
import threading
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from . import cli
from .detect import Report, Sub
from .money import step, totals, yearly
from .parse import Event
from .remind import CANCEL_LINKS
from .report import _next, decision_text, sections, usage_text

UI_DIR = Path(__file__).parent / "ui"
CADENCE = {
    "28d": "every 28 days",
    "month": "monthly",
    "84d": "every 84 days",
    "quarter": "quarterly",
    "year": "yearly",
}
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
}
CSP = (
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; "
    "font-src 'self'; connect-src 'self'"
)
CHOICES = ("keep", "cancel", "clear")
MAX_BODY = 4096

# ---------------------------------------------------------------- data for the page


def _sources(events: list[Event]) -> dict[str, list[str]]:
    seen: dict[str, set[str]] = {}
    for e in events:
        seen.setdefault(e.merchant, set()).add(e.source)
    return {m: sorted(v) for m, v in seen.items()}


def _whole(paise: int) -> int:
    """Totals read better in whole rupees."""
    return (paise + 50) // 100 * 100


def _cap(text: str) -> str:
    return text[:1].upper() + text[1:]


def _status(s: Sub, today: date) -> tuple[str, str]:
    """(words, tone). Tone `loss` is money leaving or about to; `gain` is a cancel that held."""
    if s.alert:
        return "Charged after you cancelled", "loss"
    if s.status == "trial":
        word = "Trial " if s.kind == "trial" else "AutoPay "
        live = s.next_renewal >= today
        return word + _next(s, today), "loss" if live and s.amount else "quiet"
    if s.status == "ended":
        return "Cancelled, no charge since", "gain"
    if s.status == "cancelling":
        return "Cancelled, watching for a charge", "gain"
    if s.status == "stopped":
        return "Stopped on its own", "quiet"
    if s.usage == "unused":
        return _cap(usage_text(s, today)), "loss"
    if s.kept:
        return "Kept for this cycle", "quiet"
    if s.usage in ("used", "unknown"):
        return _cap(usage_text(s, today)), "quiet"
    return "Next " + _next(s, today), "quiet"


def _steps(link: str | None) -> list[str]:
    first = (
        "Open your manage page and choose cancel."
        if link
        else "Cancel where you subscribed: the app, its website or your bank's AutoPay list."
    )
    return [first, "Confirm here. subwatch counts it as saved once the due date passes unpaid."]


def _row(s: Sub, today: date, sources: dict[str, list[str]]) -> dict:
    words, tone = _status(s, today)
    link = CANCEL_LINKS.get(s.merchant)
    cancelled = bool(s.decision and s.decision["choice"] == "cancel")
    return {
        "key": s.key,
        "name": s.name,
        "kind": s.kind,
        "category": s.category,
        "state": s.status,
        "cadence": CADENCE[s.period],
        "amount": s.amount,
        "approx": s.approx,
        "yearly": yearly(s.amount, s.period) if s.amount else 0,
        "last_charge": s.charges[-1][0].isoformat() if s.charges else None,
        "next": _next(s, today),
        "status": words,
        "tone": tone,
        "decision": decision_text(s, today) if s.category == "service" else "",
        "cancelled": cancelled,
        "alert": bool(s.alert),
        "usage": s.usage,
        "kept": s.kept,
        "saved": s.saved,
        "sources": sources.get(s.merchant, []),
        "link": link,
        "steps": _steps(link),
    }


def _calendar(report: Report, days: int = 30) -> list[dict]:
    """Charges and trial ends in the next `days` days, one entry per day they land on."""
    today, end, out = report.today, report.today + timedelta(days=days - 1), []
    for s in report.subs:
        if s.status not in ("active", "trial") or not s.amount:
            continue
        loss = s.usage == "unused"
        d = s.next_renewal
        if s.status == "active" and d < today:
            d = today  # past its due date but inside the bank's posting lag
        once = s.status == "trial"
        while today <= d <= end:
            kind = "trial" if once and s.kind == "trial" else "charge"
            out.append(
                {
                    "date": d.isoformat(),
                    "name": s.name,
                    "amount": s.amount,
                    "approx": s.approx,
                    "kind": kind,
                    "loss": loss,
                    "state": s.status,
                    "category": s.category,
                    "usage": s.usage,
                    "key": s.key,
                }
            )
            if once:
                break
            d = step(d, s.period)
    for name, paise, due, approx in report.expiring:
        if today <= due <= end:
            out.append(
                {
                    "date": due.isoformat(),
                    "name": name,
                    "amount": paise,
                    "approx": approx,
                    "kind": "credits",
                    "loss": True,
                    "state": "active",
                    "category": "service",
                    "key": None,
                }
            )
    return sorted(out, key=lambda c: (c["date"], -c["amount"]))


def snapshot(report: Report, events: list[Event], *, live: bool = False, demo: bool = False):
    today = report.today
    if not events:
        return {"empty": True, "live": live, "demo": demo, "today": today.isoformat()}
    src = _sources(events)
    trials, active, commit, ended = sections(report).values()
    ledger = sorted(trials + active, key=lambda s: -yearly(s.amount, s.period))
    paying = [s for s in report.subs if s.status == "active" and s.category != "commitment"]
    pay_year = sum(yearly(s.amount, s.period) for s in paying)
    cancelled = [s for s in report.subs if s.decision and s.decision["choice"] == "cancel"]
    cancelled = [s for s in cancelled if s.status in ("cancelling", "ended")]
    t = totals(report.subs, report.credits_30, report.credits_365)
    soon = [s for s in trials if 0 <= (s.next_renewal - today).days <= 7]
    return {
        "empty": False,
        "live": live,
        "demo": demo,
        "today": today.isoformat(),
        "summary": {
            "paying": len(paying),
            "monthly": _whole((pay_year + 6) // 12),
            "trials_soon": len(soon),
            "wasted": _whole(t["wasted"]),
            "cancelled": len(cancelled),
            "cancelled_name": cancelled[0].name if len(cancelled) == 1 else None,
            "cancelled_yearly": _whole(sum(yearly(s.amount, s.period) for s in cancelled)),
            "saved": _whole(t["saved"]),
            "alerts": sum(1 for s in report.subs if s.alert),
            "commitments_monthly": _whole(t["commitments_monthly"]),
        },
        "calendar": _calendar(report),
        "groups": {
            "ledger": [_row(s, today, src) for s in ledger],
            "commitments": [_row(s, today, src) for s in commit],
            "ended": [_row(s, today, src) for s in ended],
        },
    }


# ---------------------------------------------------------------- one-file page


def static_page(snap: dict) -> str:
    """index.html with the CSS, fonts, JS and data inlined: it works from file:// and Pages."""
    page = (UI_DIR / "index.html").read_text(encoding="utf-8")
    css = (UI_DIR / "app.css").read_text(encoding="utf-8")
    js = (UI_DIR / "app.js").read_text(encoding="utf-8")

    def font(m: re.Match) -> str:
        raw = (UI_DIR / "fonts" / m.group(1)).read_bytes()
        return f"url(data:font/woff2;base64,{base64.b64encode(raw).decode()})"

    css = re.sub(r"url\(fonts/([\w.-]+)\)", font, css)
    data = json.dumps(snap).replace("</", "<\\/")
    link, script = '<link rel="stylesheet" href="app.css">', '<script type="module" src="app.js">'
    assert link in page and script in page, "index.html no longer matches the inliner"
    page = page.replace(link, f"<style>{css}</style>")
    return page.replace(
        script + "</script>",
        f'<script type="application/json" id="subwatch-data">{data}</script>'
        f'<script type="module">{js}</script>',
    )


# ---------------------------------------------------------------- server


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False  # on Windows it lets a second process share a taken port

    def __init__(self, args, token: str, port: int = 0):
        super().__init__(("127.0.0.1", port), Handler)
        self.args, self.token, self.lock = args, token, threading.Lock()
        self.hosts = {f"127.0.0.1:{self.port}", f"localhost:{self.port}"}
        self.demo_dir: Path | None = None
        self._real_home = os.environ.get("SUBWATCH_HOME")

    def start_demo(self) -> None:
        """Switch to a throwaway copy of the synthetic data. Every write lands in a temp folder
        that stop_demo deletes; the real ~/.subwatch is never opened."""
        from .synthetic import generate

        with self.lock:
            if self.demo_dir:
                return
            work = Path(tempfile.mkdtemp(prefix="subwatch-demo-"))
            self.demo_dir = work
            os.environ["SUBWATCH_HOME"] = str(work / "home")
            today = cli.today_of(self.args)
            generate(work / "data", today, noise=300)
            events: list[Event] = []
            for f in cli._files(work / "data"):
                events += cli.scan_file(f)[0]
            cli.add_events(events)
            state = cli.load_state()
            state["decisions"] = cli.demo_decisions(events, today)
            state["ignore"] = ["naman v"]
            cli.save_state(state)

    def stop_demo(self) -> None:
        with self.lock:
            if not self.demo_dir:
                return
            if self._real_home is None:
                os.environ.pop("SUBWATCH_HOME", None)
            else:
                os.environ["SUBWATCH_HOME"] = self._real_home
            shutil.rmtree(self.demo_dir, ignore_errors=True)
            self.demo_dir = None

    @property
    def port(self) -> int:
        return self.server_address[1]


class Handler(BaseHTTPRequestHandler):
    server: Server
    server_version = "subwatch"
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code: int, body: bytes, ctype: str, cache: str = "no-store") -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, code: int, obj) -> None:
        self._send(code, json.dumps(obj).encode(), "application/json")

    def _guard(self, api: bool) -> bool:
        """Host (DNS rebinding) for everything, token for the API. True when allowed."""
        if self.headers.get("Host", "") not in self.server.hosts:
            self._json(403, {"error": "bad host"})
            return False
        if api and not secrets.compare_digest(self.headers.get("X-Token", ""), self.server.token):
            self._json(403, {"error": "missing or wrong token"})
            return False
        return True

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        if not self._guard(path.startswith("/api/")):
            return
        if path == "/api/state":
            return self._state()
        if path.startswith("/api/"):
            return self._json(404, {"error": "no such endpoint"})
        self._static(path)

    def do_POST(self) -> None:
        path = urlsplit(self.path).path
        if not self._guard(True):
            return
        if path not in ("/api/decision", "/api/demo"):
            return self._json(404, {"error": "no such endpoint"})
        origin = self.headers.get("Origin")
        if origin and origin.removeprefix("http://") not in self.server.hosts:
            return self._json(403, {"error": "bad origin"})
        if path == "/api/demo":
            self.rfile.read(min(int(self.headers.get("Content-Length", "0") or 0), MAX_BODY))
            try:
                self.server.start_demo()
            except (OSError, ValueError) as e:
                return self._json(500, {"error": f"could not build the demo data: {e}"})
            return self._state()
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            return self._json(415, {"error": "send JSON"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_BODY:
                raise ValueError
            body = json.loads(self.rfile.read(size))
            key, choice = body["key"], body["choice"]
            if choice not in CHOICES or not isinstance(key, str):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self._json(400, {"error": "expected {key, choice: keep|cancel|clear}"})
        self._decide(key, choice)

    def _snapshot(self) -> dict:
        report, _ = cli.current(self.server.args)
        return snapshot(report, cli.load_events(), live=True, demo=bool(self.server.demo_dir))

    def _state(self) -> None:
        try:
            with self.server.lock:
                snap = self._snapshot()
        except (OSError, ValueError, KeyError) as e:
            return self._json(500, {"error": f"could not read your subwatch data: {e}"})
        self._json(200, snap)

    def _decide(self, key: str, choice: str) -> None:
        try:
            with self.server.lock:
                report, state = cli.current(self.server.args)
                sub = next((s for s in report.subs if s.key == key), None)
                if sub is None:
                    return self._json(404, {"error": f"no subscription {key!r}"})
                cli.decide(state, sub.merchant, choice, report.today)
                cli.save_state(state)
                snap = self._snapshot()
        except (OSError, ValueError, KeyError) as e:
            return self._json(500, {"error": f"could not save: {e}"})
        self._json(200, snap)

    def _static(self, path: str) -> None:
        name = unquote(path).lstrip("/") or "index.html"
        try:
            file = (UI_DIR / name).resolve()
            ok = file.is_relative_to(UI_DIR.resolve()) and file.is_file()
        except (OSError, ValueError):
            ok = False
        if not ok or file.suffix not in TYPES:
            return self._json(404, {"error": "not found"})
        self._send(200, file.read_bytes(), TYPES[file.suffix], "no-cache")


def serve(args, port: int = 0, open_browser: bool = True) -> int:
    server = Server(args, secrets.token_urlsafe(32), port)
    if getattr(args, "demo", False):
        print("Building demo data ...", flush=True)
        server.start_demo()
    url = f"http://127.0.0.1:{server.port}/#t={server.token}"
    print(
        f"subwatch ui: {url}\nLocal only. Ctrl+C to stop."
        + (" Demo data is deleted on exit." if server.demo_dir else ""),
        flush=True,
    )
    if open_browser:
        cli.webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        server.stop_demo()
    return 0
