"""Real Chromium UI checks against a fresh, credential-free IntentSync instance.

Run with: python -m pip install playwright==1.51.0
          python -m playwright install chromium
          python scripts/ui-smoke.py
No live Terminal 3 or OpenAI calls, payments, or production data.
"""
from contextlib import contextmanager
from pathlib import Path
import os
import socket
import subprocess
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright, expect


ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def runtime():
    with tempfile.TemporaryDirectory(prefix="intentsync-ui-") as directory:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        origin = f"http://127.0.0.1:{port}"
        env = {
            k: v for k, v in os.environ.items()
            if not k.startswith(("T3N_", "OPENAI_", "INTENTSYNC_"))
            and k not in {"DATABASE_URL", "WORKSPACE_DB_PATH", "PUBLIC_ORIGIN"}
        }
        env.update(NODE_ENV="test", HOST="127.0.0.1", PORT=str(port),
                   EVIDENCE_DIR=directory, T3N_OWNER_AUTH_ENABLED="0")
        with open(Path(directory) / "server.log", "w+") as log:
            child = subprocess.Popen(["node", "src/server.mjs"], cwd=ROOT,
                                     env=env, stdout=log, stderr=log)
            try:
                for _ in range(100):
                    if child.poll() is not None:
                        log.seek(0)
                        raise RuntimeError(log.read())
                    try:
                        with urllib.request.urlopen(origin + "/health", timeout=1) as resp:
                            if resp.status == 200:
                                break
                    except OSError:
                        time.sleep(.1)
                else:
                    raise RuntimeError("HTTP runtime did not start")
                yield origin
            finally:
                child.terminate()
                try:
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


def wait_ready(page):
    expect(page.locator("#main")).to_have_attribute("aria-busy", "false", timeout=15000)


def no_overflow(page, label):
    width, scroll_width = page.evaluate(
        "[document.documentElement.clientWidth, document.documentElement.scrollWidth]"
    )
    assert scroll_width <= width + 1, f"{label}: horizontal overflow {scroll_width}>{width}"


def nav(page, view):
    page.locator(f'nav button[data-view="{view}"]').click()
    expect(page.locator(f"#view-{view}")).to_be_visible()
    expect(page.locator(f'nav button[data-view="{view}"]')).to_have_attribute("aria-current", "page")


def receipt_count(page):
    return page.evaluate("fetch('/api/review/cases').then(r=>r.json()).then(r=>r.cases.length)")


def run(browser, origin, width, height, touch, screenshot_dir=None):
    context = browser.new_context(viewport={"width": width, "height": height},
                                  has_touch=touch, is_mobile=touch, device_scale_factor=1)
    page = context.new_page()
    page.set_default_timeout(10000)
    errors, external_requests = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))
    def no_external(route):
        if route.request.url.startswith(origin + "/"):
            route.continue_()
        else:
            external_requests.append(route.request.url)
            route.abort()
    page.route("**/*", no_external)
    page.goto(origin)
    wait_ready(page)
    expect(page.locator("#view-review")).to_be_visible()
    no_overflow(page, "review")
    assert page.locator(".topbar").bounding_box()["height"] <= 60
    assert receipt_count(page) == 0
    if touch:
        for view in ["review", "cases", "evidence", "trust", "settings"]:
            assert page.locator(f'nav button[data-view="{view}"]').bounding_box()["height"] >= 44
        # The loading indicator must never displace the app bar controls.
        def bar_boxes():
            return [page.locator(selector).bounding_box() for selector in
                    (".brand", ".status-pill", "#workspace-button")]
        # Simulate long labels inserted by browser translation, without
        # relying on a remote translation service during CI.
        labels = page.locator(".status-pill > span, nav .nav-label")
        original = labels.all_text_contents()
        def translate(values):
            labels.evaluate_all("(els, text) => els.forEach((el,i)=>el.textContent=text[i])", values)
        translate(["Ambiente de testes", "Revisão", "Casos", "Evidências", "Confiança", "Área de trabalho"])
        brand, badge, settings = bar_boxes()
        page.locator("#busy-indicator").evaluate("el => el.classList.remove('hidden')")
        assert bar_boxes() == [brand, badge, settings]
        assert brand["x"] + brand["width"] <= badge["x"]
        assert badge["x"] + badge["width"] <= settings["x"]
        assert settings["x"] + settings["width"] <= width
        assert page.locator("#busy-indicator").bounding_box()["height"] <= 3
        page.locator("#busy-indicator").evaluate("el => el.classList.add('hidden')")
        assert labels.evaluate_all("els => els.every(el => el.scrollWidth <= el.clientWidth + 1)")
        assert page.locator(".brand > span").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        no_overflow(page, "Portuguese app bar")
        translate(original)
        # Navigation must fit the viewport without horizontal clipping.
        last = page.locator('nav button[data-view="settings"]').bounding_box()
        assert last["x"] + last["width"] <= width
    # Keyboard navigation for accessible tabs.
    page.locator("#tab-intent").focus()
    page.keyboard.press("ArrowRight")
    expect(page.locator("#tab-structured")).to_have_attribute("aria-selected", "true")
    page.keyboard.press("ArrowLeft")
    expect(page.locator("#tab-intent")).to_have_attribute("aria-selected", "true")
    assert page.locator(".brand img").evaluate("el => el.naturalWidth > 0")
    assert page.request.get(origin + "/favicon.svg").status == 200
    if screenshot_dir:
        page.screenshot(path=str(screenshot_dir / f"desk-{width}.png"))
    for demo, action, result in [("vendor", "Request clarification", "Needs clarification"),
                                 ("within", "Decline plan", "Declined")]:
        page.locator(f'[data-demo="{demo}"]').click()
        expect(page.locator("#review-status")).to_have_text("Awaiting confirmation")
        page.get_by_role("button", name=action).click()
        expect(page.locator("#review-status")).to_have_text(result)
        page.reload()
        wait_ready(page)
        expect(page.locator("#review-status")).to_have_text(result)
        assert receipt_count(page) == 0
        if demo == "vendor":
            page.get_by_role("button", name="Revise request").click()
            assert not page.locator('[name="vendor"]').is_checked()
            # A fresh browser session restores the empty desk.
            page.context.clear_cookies()
            page.reload()
            wait_ready(page)
    if touch:
        manifest = page.request.get(origin + "/manifest.webmanifest").json()
        assert manifest["display"] == "standalone"
        assert manifest["start_url"] == "/#review"
        for icon in manifest["icons"]:
            image = page.request.get(origin + icon["src"])
            assert image.ok and image.headers["content-type"] == "image/png"
            assert int.from_bytes(image.body()[16:20], "big") == int(icon["sizes"].split("x")[0])
        assert page.request.get(origin + "/sw.js").ok
        assert page.locator("#sample-preview").bounding_box()["height"] >= 48
    # A direct synthetic sample goes through the actual compiler but cannot record anything.
    if touch:
        page.locator("#sample-preview").tap()
    else:
        page.locator("#sample-preview").click()
    expect(page.locator("#review-status")).to_have_text("Awaiting confirmation")
    expect(page.locator("#review")).to_contain_text("Exception review required")
    wait_ready(page)
    assert receipt_count(page) == 0
    no_overflow(page, "compiled sample")
    compose = page.locator(".compose-panel").bounding_box()
    decision = page.locator(".decision-panel").bounding_box()
    policy = page.locator(".policy-card").bounding_box()
    if touch:
        assert compose["y"] < decision["y"] < policy["y"], "mobile reading axis"
        assert page.locator(".review-layout .panel-column").first.locator(".decision-panel").count() == 1, "mobile DOM order"
    else:
        assert 0 <= policy["y"] - (compose["y"] + compose["height"]) <= 16, "desktop column gap"
    if width >= 355:
        amount_y = page.locator('#payment input[name="amount"]').bounding_box()["y"]
        limit_y = page.locator('#payment input[name="limit"]').bounding_box()["y"]
        assert abs(amount_y - limit_y) <= 1, "unaligned amount and limit inputs"
    if screenshot_dir:
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(path=str(screenshot_dir / f"review-{width}.png"))
        page.screenshot(path=str(screenshot_dir / f"full-{width}.png"), full_page=True)
    page.get_by_role("button", name="Confirm local review").click()
    expect(page.locator("#review-status")).to_have_text("Recorded")
    wait_ready(page)
    assert receipt_count(page) == 1
    page.locator("#open-exceptions").click()
    expect(page.locator("#pending-total")).to_contain_text("USD 12,000.00")
    expect(page.locator("#cases")).to_contain_text("Exception pending")
    no_overflow(page, "cases")
    if screenshot_dir:
        page.screenshot(path=str(screenshot_dir / f"cases-{width}.png"))
    page.locator("#cases tbody button").click()
    expect(page.locator("#view-evidence")).to_be_visible()
    expect(page.locator("#evidence")).to_contain_text("Money transferred")
    expect(page.locator("#evidence")).to_contain_text("Local deterministic")
    expect(page.locator("#receipts [aria-current=true]")).to_have_count(1)
    wait_ready(page)
    no_overflow(page, "evidence")
    # Back/forward preserves a safe view fragment; no secret is encoded in the URL.
    page.go_back()
    expect(page.locator("#view-cases")).to_be_visible()
    page.go_forward()
    expect(page.locator("#view-evidence")).to_be_visible()
    nav(page, "trust")
    expect(page.locator("#owner-state")).to_have_text("Not enabled")
    expect(page.locator("#gate-owner")).to_have_text("Not enabled")
    expect(page.locator("#gate-execution")).to_have_text("Not verified")
    assert not page.locator("#owner-login").is_visible()
    assert not page.locator("#owner-execute").is_visible()
    assert page.evaluate("fetch('/api/owner/evidence').then(r=>r.status)") == 401
    expect(page.locator("#connection-title")).to_have_text("Service check incomplete")
    expect(page.locator("#analytics-local")).to_have_text("1")
    expect(page.locator("#diagnostics-panel")).not_to_have_attribute("open", "")
    if screenshot_dir:
        page.screenshot(path=str(screenshot_dir / f"center-{width}.png"))
    page.locator("#integration-check").click()
    expect(page.locator("#integration-state")).to_have_text("not configured")
    wait_ready(page)
    no_overflow(page, "trust")
    if screenshot_dir:
        page.screenshot(path=str(screenshot_dir / f"trust-{width}.png"))
    # Workspace creation and recovery, including protection of the one-time key.
    nav(page, "settings")
    page.locator('#create-form input[name="name"]').fill(f"UI test {width}")
    page.locator('#create-form input[name="limit"]').fill("250000")
    page.locator("#create-form button").click()
    expect(page.locator("#created-key")).to_be_visible()
    wait_ready(page)
    key = page.locator("#access-key").text_content()
    assert key.startswith("isw_") and len(key) == 68
    assert page.locator("#leave-workspace").is_disabled()
    page.locator('nav button[data-view="review"]').click()
    expect(page.locator("#view-settings")).to_be_visible()
    expect(page.locator("#app-alert")).to_contain_text("Save your workspace access key")
    page.locator("#hide-key").click()
    expect(page.locator("#created-key")).not_to_be_visible()
    expect(page.locator("#workspace-next")).to_be_visible()
    assert page.locator("#access-key").text_content() == ""
    no_overflow(page, "workspace")
    page.locator('#workspace-next button[data-view="review"]').click()
    expect(page.locator("#view-review")).to_be_visible()
    page.locator("#sample-preview").click()
    expect(page.locator("#review")).to_contain_text("$2,500.00")
    expect(page.locator("#review")).to_contain_text("$3,000.00")
    wait_ready(page)
    assert receipt_count(page) == 0  # guest receipt not carried into workspace
    nav(page, "settings")
    page.locator("#leave-workspace").click()
    wait_ready(page)
    page.locator('#restore-form input[name="accessKey"]').fill(key)
    page.locator("#restore-form button").click()
    expect(page.locator("#view-review")).to_be_visible()
    wait_ready(page)
    expect(page.locator("#policy-caption")).to_contain_text("Workspace policy")
    assert receipt_count(page) == 0
    nav(page, "trust")
    expect(page.locator("#owner-evidence-count")).to_have_text("0")
    ledger = page.evaluate("fetch('/api/owner/evidence').then(r=>r.json())")
    assert ledger["syntheticOnly"] is True and ledger["countsTowardAdoption"] is False and ledger["runs"] == []
    assert not page.locator("#owner-execute").is_visible()
    no_overflow(page, "workspace evidence")
    # Simulate a verified sandbox owner without giving the browser wallet keys.
    report = dict(status="granted", ownerIdentityVerified=True, accessState="active",
                  ownerDid="did:t3n:"+"1"*40, agentDid="did:t3n:"+"2"*40,
                  tenantDid="did:t3n:"+"3"*40, contractVersion="0.1.0",
                  contract="z:"+"3"*40+":intentsync-private-review",
                  memberGrantVerified=True, stored=True, delegatedEnabled=True,
                  grantExpiresAt=int(time.time())+1200)
    page.route("**/api/owner/status", lambda route: route.fulfill(json=report))
    saved = report.copy()
    report.update(status="authenticated", stored=False, memberGrantVerified=False, availableCredits=None)
    nav(page, "review")
    nav(page, "trust")
    expect(page.locator("#owner-credits")).to_be_visible()
    expect(page.locator("#owner-store")).to_be_hidden()
    def credits(route):
        report.update(availableCredits="0")
        route.fulfill(json=report)
    page.route("**/api/owner/credits", credits)
    page.locator("#owner-credits").click()
    expect(page.locator("#owner-action-note")).to_contain_text("Fund your sandbox")
    expect(page.locator("#owner-store")).to_be_hidden()
    report.clear()
    report.update(saved)
    calls = []
    def revoke(route):
        calls.append(route.request.post_data_json)
        report.update(status="stored", memberGrantVerified=False, accessState="revoked", grantExpiresAt=None)
        route.fulfill(json=report)
    page.route("**/api/owner/revoke", revoke)
    nav(page, "review")
    nav(page, "trust")
    expect(page.locator("#owner-revoke")).to_be_visible()
    expect(page.locator("#owner-rows")).to_contain_text(report["tenantDid"])
    no_overflow(page, "direct review grant")
    def monitor(route):
        assert route.request.post_data_json == {}
        report["monitor"] = dict(checkedAt=int(time.time()*1000), available="0",
                                 deployment="verified", organisation="not_verified",
                                 issues=["fund","organisation"])
        route.fulfill(json=report)
    page.route("**/api/owner/monitor", monitor)
    page.locator("#monitor-auto").click()
    expect(page.locator("#monitor-mode")).to_have_text("Watching")
    expect(page.locator("#monitor-alerts")).to_contain_text("balance is zero")
    expect(page.locator("#monitor-balance")).to_have_text("0")
    no_overflow(page, "monitor")
    page.locator("#monitor-auto").click()
    expect(page.locator("#monitor-mode")).to_have_text("Manual")
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.locator("#owner-execute").click()
    report.pop("monitor")
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.locator("#owner-revoke").click()
    assert calls == []
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#owner-revoke").click()
    expect(page.locator("#owner-rows")).to_contain_text("revoked")
    expect(page.locator("#owner-execute")).to_be_hidden()
    assert calls == [{"confirm": True}]
    assert not errors, errors
    assert not external_requests, external_requests
    context.close()
    print(f"PASS {width}x{height}: review, confirmation, receipts, navigation, trust, key recovery; no overflow or external requests")


def main():
    screenshot_dir = os.environ.get("UI_SCREENSHOT_DIR")
    if screenshot_dir:
        screenshot_dir = Path(screenshot_dir)
        screenshot_dir.mkdir(parents=True, exist_ok=True)
    with runtime() as origin, sync_playwright() as p:
        launch = {"headless": True, "args": ["--no-sandbox"]}
        if os.environ.get("UI_CHROMIUM_EXECUTABLE"):
            launch["executable_path"] = os.environ["UI_CHROMIUM_EXECUTABLE"]
        browser = p.chromium.launch(**launch)
        try:
            for width, height, touch in [(1440, 900, False), (390, 844, True), (320, 720, True)]:
                run(browser, origin, width, height, touch, screenshot_dir)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
