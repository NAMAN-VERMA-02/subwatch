import argparse
import http.client
import json
import threading
from datetime import date

import pytest

from subwatch import cli
from subwatch.cli import main
from subwatch.synthetic import generate
from subwatch.webui import Server

TODAY = "2026-11-09"
TOKEN = "test-token"


@pytest.fixture
def server(tmp_path, monkeypatch):
    monkeypatch.setenv("SUBWATCH_HOME", str(tmp_path / "home"))
    data = tmp_path / "exports"
    generate(data, date.fromisoformat(TODAY), noise=0)
    assert main(["scan", str(data)]) == 0
    args = argparse.Namespace(today=TODAY)
    srv = Server(args, TOKEN)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv
    srv.shutdown()
    srv.server_close()


def call(srv, path, method="GET", body=None, headers=None, host=None):
    conn = http.client.HTTPConnection("127.0.0.1", srv.port, timeout=10)
    h = {"Host": host or f"127.0.0.1:{srv.port}", **(headers or {})}
    if body is not None:
        body = json.dumps(body)
        h.setdefault("Content-Type", "application/json")
    conn.request(method, path, body=body, headers=h)
    res = conn.getresponse()
    return res.status, dict(res.getheaders()), res.read()


def authed(**extra):
    return {"X-Token": TOKEN, **extra}


def test_api_needs_the_token(server):
    assert call(server, "/api/state")[0] == 403
    assert call(server, "/api/state", headers={"X-Token": "nope"})[0] == 403
    assert call(server, "/api/decision", "POST", {"key": "x", "choice": "keep"})[0] == 403


def test_bad_host_is_refused(server):
    for host in ("evil.example", f"evil.example:{server.port}"):
        assert call(server, "/api/state", headers=authed(), host=host)[0] == 403
        assert call(server, "/", host=host)[0] == 403
    assert call(server, "/api/state", headers=authed(), host=f"localhost:{server.port}")[0] == 200


def test_state_has_the_ledger(server):
    status, headers, body = call(server, "/api/state", headers=authed())
    assert status == 200
    snap = json.loads(body)
    assert snap["live"] and not snap["empty"]
    rows = snap["groups"]["ledger"]
    assert rows and all(rows[i]["yearly"] >= rows[i + 1]["yearly"] for i in range(len(rows) - 1))
    assert snap["summary"]["paying"] > 0
    assert "script-src 'self'" in headers["Content-Security-Policy"]
    assert headers["X-Content-Type-Options"] == "nosniff"
    assert "Access-Control-Allow-Origin" not in headers


def test_static_files_and_traversal(server):
    status, _, body = call(server, "/")
    assert status == 200 and b"app.js" in body
    assert call(server, "/app.css")[0] == 200
    for path in ("/../pyproject.toml", "/%2e%2e/pyproject.toml", "/..%5c..%5cpyproject.toml"):
        assert call(server, path)[0] == 404
    assert call(server, "/webui.py")[0] == 404


def test_cancel_is_a_post_and_uses_review_state(server):
    key = next(r["key"] for r in _rows(server) if r["category"] == "service" and not r["cancelled"])
    assert call(server, f"/api/decision?key={key}", headers=authed())[0] == 404  # not a GET
    bad = call(server, "/api/decision", "POST", {"key": key, "choice": "delete"}, authed())
    assert bad[0] == 400
    status, _, body = call(
        server, "/api/decision", "POST", {"key": key, "choice": "cancel"}, authed()
    )
    assert status == 200
    row = next(r for r in json.loads(body)["groups"]["ledger"] if r["key"] == key)
    assert row["cancelled"]
    assert cli.load_state()["decisions"][key.split("@")[0]]["choice"] == "cancel"
    undo = call(server, "/api/decision", "POST", {"key": key, "choice": "clear"}, authed())
    assert not next(r for r in json.loads(undo[2])["groups"]["ledger"] if r["key"] == key)[
        "cancelled"
    ]
    missing = call(server, "/api/decision", "POST", {"key": "nope", "choice": "keep"}, authed())
    assert missing[0] == 404


def test_foreign_origin_cannot_post(server):
    h = authed(Origin="http://evil.example")
    assert call(server, "/api/decision", "POST", {"key": "x", "choice": "keep"}, h)[0] == 403


def test_empty_home_reports_empty(tmp_path, monkeypatch):
    monkeypatch.setenv("SUBWATCH_HOME", str(tmp_path / "none"))
    srv = Server(argparse.Namespace(today=TODAY), TOKEN)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        snap = json.loads(call(srv, "/api/state", headers=authed())[2])
        assert snap["empty"] is True
    finally:
        srv.shutdown()
        srv.server_close()


def _rows(server):
    return json.loads(call(server, "/api/state", headers=authed())[2])["groups"]["ledger"]
