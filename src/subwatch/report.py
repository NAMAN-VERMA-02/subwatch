"""Terminal summary and a single-file HTML dashboard."""

from __future__ import annotations

from datetime import date

from .detect import Report, Sub
from .money import PERIOD_WORD, duration, inr, short_date, totals, when, yearly
from .remind import alert_text


def whole(paise: int) -> str:
    """Totals read better in whole rupees."""
    return inr((paise + 50) // 100 * 100)


def usage_text(s: Sub, today: date) -> str:
    if s.usage == "used":
        return f"used {short_date(s.last_used, today)}"
    if s.usage == "unused":
        return f"unused {duration((today - s.unused_since).days)}"
    if s.usage == "unknown":
        return "no usage signal: review"
    return "-"


def decision_text(s: Sub, today: date) -> str:
    d = s.decision
    if not d:
        return "not decided" if s.category == "service" else "-"
    word = {"keep": "keep", "cancel": "cancelling", "unused": "not using"}[d["choice"]]
    return f"{word} since {short_date(d['on'], today)}"


def sections(report: Report) -> dict[str, list[Sub]]:
    by_status = {
        "Trials and upcoming AutoPay": [s for s in report.subs if s.status == "trial"],
        "Active subscriptions": [
            s
            for s in report.subs
            if s.kind == "sub"
            and s.status in ("active", "cancelling")
            and s.category != "commitment"
        ],
        "Commitments (EMI, SIP, rent, insurance)": [
            s
            for s in report.subs
            if s.status in ("active", "cancelling") and s.category == "commitment"
        ],
        "Ended or stopped": [s for s in report.subs if s.status in ("ended", "stopped")],
    }
    for subs in by_status.values():
        subs.sort(key=lambda s: -yearly(s.amount, s.period))
    return by_status


def _next(s: Sub, today: date) -> str:
    if s.status == "trial":
        if s.next_renewal < today:  # still in grace: the first charge may yet arrive
            day = short_date(s.next_renewal, today)
            return f"ended {day}" if s.kind == "trial" else f"was due {day}"
        return ("ends " if s.kind == "trial" else "first debit ") + when(s.next_renewal, today)
    if s.status in ("ended", "stopped"):
        if s.status == "ended":
            return "ended"
        if not s.charges:  # a trial that lapsed without charging
            return f"lapsed {short_date(s.next_renewal, today)}"
        return f"last {short_date(s.charges[-1][0], today)}"
    return short_date(s.next_renewal, today)


def terminal(report: Report) -> str:
    t = totals(report.subs, report.credits_30, report.credits_365)
    today = report.today
    out = [
        f"subwatch, as of {today.day} {today:%b %Y}",
        f"  Monthly burn {whole(t['monthly_burn'])}   Yearly burn {whole(t['yearly_burn'])}   "
        f"Wasted on unused {whole(t['wasted'])}   Saved by cancelling {whole(t['saved'])}",
        f"  Commitments {whole(t['commitments_monthly'])}/month   "
        f"AI credits {whole(t['credits_30'])} last 30 days, "
        f"{whole(t['credits_365'])} last 12 months",
    ]
    for s in report.subs:
        if s.alert:
            out.append(f"\n  ! {alert_text(s, today)}")
    for title, subs in sections(report).items():
        if not subs:
            continue
        out.append(f"\n  {title.upper()}")
        for s in subs:
            price = inr(s.amount, s.approx) if s.amount else "needs a price"
            out.append(
                f"  {s.name[:24]:<24} {price:>12} / {PERIOD_WORD[s.period]:<8} "
                f"{_next(s, today):<22} {usage_text(s, today):<24} {decision_text(s, today)}"
            )
    if report.expiring:
        out.append("\n  AI CREDITS EXPIRING")
        for name, paise, due, approx in report.expiring:
            out.append(f"  {name:<24} {inr(paise, approx):>12}   expire {when(due, today)}")
    return "\n".join(out)


def html(report: Report, events=(), demo: bool = False) -> str:
    """The `subwatch ui` page as one self-contained file, with this report embedded."""
    from .webui import snapshot, static_page

    return static_page(snapshot(report, list(events), demo=demo))
