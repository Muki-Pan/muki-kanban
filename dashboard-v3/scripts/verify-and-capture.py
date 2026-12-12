#!/usr/bin/env python3
"""Local visual/interaction capture for dashboard-v3 vs handoff checklist."""

from __future__ import annotations

import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ.get("DASHBOARD_URL", "http://127.0.0.1:5173/")
OUT = Path(
    os.environ.get(
        "SCREENSHOT_DIR",
        "/cursor/stores/bc-10804526-ba51-42f1-91c9-75590b9e39c0/media/dashboard-v07",
    )
)
OUT.mkdir(parents=True, exist_ok=True)

checks: list[dict] = []
errors: list[str] = []


def record(case_id: str, name: str, ok: bool, note: str = "") -> None:
    checks.append(
        {
            "id": case_id,
            "name": name,
            "result": "PASS" if ok else "FAIL",
            "note": note,
        }
    )
    assert ok, f"{case_id} {name}: {note}"


def bucket(page):
    return page.evaluate("() => window.__waterfall.getState().buckets")


def selected(page):
    return page.evaluate("() => window.__waterfall.getState().selectedFocusId")


def main() -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        page = browser.new_page(
            viewport={"width": 1440, "height": 900},
            device_scale_factor=1,
        )
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE, wait_until="networkidle")
        page.wait_for_timeout(400)

        def shot(name: str) -> None:
            page.wait_for_timeout(250)
            page.screenshot(
                path=str(OUT / name),
                full_page=False,
                animations="disabled",
            )

        # V01 / initial
        html_class = page.locator("html").get_attribute("class") or ""
        record("V01", "default dark 1440x900", "dark" in html_class and "light" not in html_class)
        b = bucket(page)
        record(
            "I-init",
            "initial buckets",
            b
            == {
                "inbox": ["act-pluvia-review", "act-waterfall-ia"],
                "focus": ["act-lyric-editor", "act-portfolio-cases"],
                "later": [],
                "done": [],
            },
            str(b),
        )
        record(
            "I01",
            "Inbox actions only 稍后/先做",
            page.locator('#inbox [data-act*=":later"]').count() >= 1
            and page.locator('#inbox [data-act*=":focus"]').count() >= 1
            and page.locator("#inbox").get_by_text("扔回 Inbox").count() == 0,
        )
        record("V04", "reason visible + mono agent", page.locator("#inbox .msg p").count() >= 1 and page.locator("#inbox .agent").count() >= 1)
        shot("01-dashboard-dark.png")

        # I02 Later round-trip
        page.locator('[data-act="move:act-pluvia-review:inbox:later"]').click()
        b = bucket(page)
        record("I02a", "Inbox → Later", b["later"] == ["act-pluvia-review"] and "act-pluvia-review" not in b["inbox"])
        record("V05", "Later same msg class", page.locator("#later-list article.msg").count() == 1)
        record(
            "I02b",
            "Later only return",
            page.locator('#later-list [data-act="move:act-pluvia-review:later:inbox"]').count() == 1
            and page.locator("#later-list").get_by_text("先做").count() == 0,
        )
        shot("02-later.png")

        page.locator('[data-act="move:act-pluvia-review:later:inbox"]').click()
        b = bucket(page)
        record("I02c", "Later → Inbox same id", b["inbox"].count("act-pluvia-review") == 1 and not b["later"])
        rejected = page.evaluate(
            "() => window.__waterfall.dispatch('move:act-pluvia-review:later:inbox')"
        )
        record("I03", "illegal repeat no-op", rejected is False)

        # I04 / I05 focus full
        page.locator('[data-act="move:act-waterfall-ia:inbox:focus"]').click()
        b = bucket(page)
        record(
            "I04",
            "Inbox → Focus selects",
            b["focus"][-1] == "act-waterfall-ia" and selected(page) == "act-waterfall-ia",
        )
        record(
            "I05a",
            "Focus 3/3 disables 先做",
            page.locator('[data-act="move:act-pluvia-review:inbox:focus"]').is_disabled(),
        )
        rejected = page.evaluate(
            "() => window.__waterfall.dispatch('move:act-pluvia-review:inbox:focus')"
        )
        record("I05b", "Focus limit guard", rejected is False)
        shot("03-focus-full.png")

        # I08 roadmap
        page.locator('[data-act="detail:act-waterfall-ia"]').click()
        record("I08", "Roadmap expand", page.locator(".detail").count() == 1)
        shot("04-roadmap-expanded.png")

        # I09 end confirm
        page.locator('[data-act="confirm:act-waterfall-ia"]').click()
        record("I09a", "End confirmation shown", page.locator(".finish").count() == 1 and "act-waterfall-ia" in bucket(page)["focus"])
        shot("05-end-confirmation.png")
        page.locator('[data-act="cancel"]').click()
        record("I09b", "Cancel keeps Focus", "act-waterfall-ia" in bucket(page)["focus"] and page.locator(".finish").count() == 0)
        page.locator('[data-act="confirm:act-waterfall-ia"]').click()
        page.locator('[data-act="move:act-waterfall-ia:focus:done"]').click()
        record("I09c", "Confirm → Journal bucket", "act-waterfall-ia" in bucket(page)["done"] and "act-waterfall-ia" not in bucket(page)["focus"])

        page.locator('[data-act="page:journal"]').click()
        record("I11a", "Journal shows ended", page.locator(".jrow").count() == 1)
        page.locator('[data-act="move:act-waterfall-ia:done:inbox"]').click()
        record("I11b", "Journal undo → Inbox", "act-waterfall-ia" in bucket(page)["inbox"] and not bucket(page)["done"])

        # I06 sort + I07 resume
        page.locator('[data-act="page:dashboard"]').first.click()
        page.locator('[data-act="sort"]').click()
        before = bucket(page)["inbox"][:]
        page.locator(f'[data-act="down:inbox:{before[0]}"]').click()
        after = bucket(page)["inbox"]
        record("I06", "Manual inbox sort", after == list(reversed(before)), f"{before} -> {after}")
        page.locator('[data-act="sort"]').click()

        page.locator('[data-act="select:act-portfolio-cases"]').click()
        record(
            "I07a",
            "Missing resume disabled",
            page.locator(".focus button.primary").is_disabled(),
        )
        page.locator('[data-act="select:act-lyric-editor"]').click() if page.locator('[data-act="select:act-lyric-editor"]').count() else None
        # lyric may have been moved — pick first focus with link
        focus_ids = bucket(page)["focus"]
        page.evaluate(
            f"() => window.__waterfall.dispatch('select:{focus_ids[0]}')"
        ) if focus_ids else None
        # Reset to known good for resume check
        page.evaluate("() => window.__waterfall.resetDemo()")
        page.wait_for_timeout(200)
        page.locator('[data-act="select:act-lyric-editor"]').click()
        href = page.locator(".focus a.primary").get_attribute("href")
        target = page.locator(".focus a.primary").get_attribute("target")
        record(
            "I07b",
            "Resume safe external URL",
            bool(href and href.startswith("https://example.com/") and target == "_blank"),
            f"{href} {target}",
        )

        # I10 Focus → Later
        page.locator('[data-act="move:act-lyric-editor:focus:later"]').click()
        b = bucket(page)
        record(
            "I10",
            "Focus → Later",
            "act-lyric-editor" in b["later"]
            and "act-lyric-editor" not in b["focus"]
            and selected(page) == "act-portfolio-cases",
        )

        # V02 theme
        page.evaluate("() => window.__waterfall.resetDemo()")
        page.wait_for_timeout(200)
        page.locator("#theme").click()
        light = page.locator("html").evaluate("e => e.classList.contains('light')")
        record("V02a", "Light theme", light)
        shot("06-dashboard-light.png")
        # state preserved across theme
        b = bucket(page)
        record(
            "V02b",
            "Theme keeps buckets",
            b["inbox"] == ["act-pluvia-review", "act-waterfall-ia"]
            and b["focus"] == ["act-lyric-editor", "act-portfolio-cases"],
        )
        page.locator("#theme").click()

        # I12 nav
        page.locator('[data-act="page:projects"]').click()
        record("I12a", "Projects preview", page.locator(".projectcard").count() == 4)
        shot("07-projects-preview.png")
        page.locator('.projectcard [data-act="project:act-lyric-editor"]').click()
        record("I12b", "Project detail", page.locator(".focus h3").count() == 1)
        page.locator('[data-act="page:dashboard"]').first.click()
        record(
            "I12c",
            "Return keeps dashboard state",
            bucket(page)["focus"] == ["act-lyric-editor", "act-portfolio-cases"],
        )

        # I14 empties after draining
        page.evaluate(
            """() => {
              const w = window.__waterfall;
              w.resetDemo();
              ['act-pluvia-review','act-waterfall-ia'].forEach(id => w.dispatch(`move:${id}:inbox:later`));
              ['act-lyric-editor','act-portfolio-cases'].forEach(id => w.dispatch(`move:${id}:focus:later`));
            }"""
        )
        page.wait_for_timeout(200)
        page.locator('[data-act="page:dashboard"]').first.click()
        record("I14a", "Inbox empty", page.locator("#inbox .empty").count() == 1)
        record("I14b", "Focus empty", page.locator(".focus-empty").count() == 1)
        page.evaluate(
            """() => {
              const w = window.__waterfall;
              const later = [...w.getState().buckets.later];
              later.forEach(id => w.dispatch(`move:${id}:later:inbox`));
              const inbox = [...w.getState().buckets.inbox];
              inbox.forEach(id => w.dispatch(`move:${id}:inbox:later`));
            }"""
        )
        # leave later with items, clear by moving all to done via focus? skip — check journal empty on reset
        page.evaluate("() => window.__waterfall.resetDemo()")
        page.locator('[data-act="page:journal"]').click()
        record("I14c", "Journal empty", page.locator(".journal .empty").count() == 1)

        # V03 narrow
        page.set_viewport_size({"width": 1280, "height": 800})
        page.locator('[data-act="page:dashboard"]').first.click()
        overflow = page.evaluate(
            "() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1"
        )
        record("V03", "1280x800 no horizontal overflow", not overflow)
        shot("08-dashboard-1280.png")

        # Q01 errors
        record("Q01", "No uncaught page errors", len(errors) == 0, "; ".join(errors))

        browser.close()

    result = {
        "url": BASE,
        "passed": sum(1 for c in checks if c["result"] == "PASS"),
        "total": len(checks),
        "checks": checks,
        "errors": errors,
        "screenshots": sorted(p.name for p in OUT.glob("*.png")),
    }
    (OUT / "checklist-results.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
