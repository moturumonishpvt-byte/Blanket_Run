"""Run node scripts/build-rehearsal.mjs before this isolated browser test."""
import os
import sys
import subprocess
from playwright.sync_api import sync_playwright


def test_twenty_to_ten():
    process = subprocess.Popen([sys.executable, "-c", "from scripts.rehearsal import main; main(0)"],
                               stdout=subprocess.PIPE, text=True)
    try:
        url = process.stdout.readline().strip().split()[-1]
        assert url.startswith("http://127.0.0.1:")
        root = url.removesuffix("/login")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel=os.getenv("TEST_BROWSER", "chrome"))
            failures = []
            conflicts = []

            def observe(response):
                if response.status == 409 and response.url.endswith("/claim"):
                    conflicts.append(response.status)
                elif response.status >= 400:
                    failures.append((response.status, response.url))

            def click(page, name):
                page.get_by_role("button", name=name, exact=True).click()

            def visit(name, mobile=False):
                page = browser.new_page(viewport={"width":390,"height":844} if mobile else {"width":1440,"height":900})
                page.set_default_timeout(12000)
                page.on("response", observe)
                page.on("pageerror", lambda e: failures.append(str(e)))
                page.goto(url)
                click(page, name)
                page.get_by_title("Sign out", exact=True).wait_for()
                return page

            def capture(page, name):
                if os.getenv("CAPTURE_DEMO"):
                    page.wait_for_timeout(1400)
                    page.screenshot(path=f"docs/screenshots/{name}.png", full_page=True)

            admin = visit("Admin")
            admin.goto(root + "/app/collection-points")
            click(admin, "Add Collection Point")
            dialog = admin.get_by_role("dialog")
            dialog.locator("input").nth(0).fill("TEST Snow")
            dialog.locator("input").nth(1).fill("1 Test Rd")
            dialog.get_by_label("Latitude").fill("51.5")
            dialog.get_by_label("Longitude").fill("-0.1")
            click(admin,"Create Depot")
            admin.get_by_text("TEST Snow",exact=True).first.wait_for()
            donor = visit("Donor A")
            donor.locator("input[type=number]").fill("20")
            donor.locator("button[type=submit]").click()
            donor.locator("tbody").get_by_text("TEST Snow").wait_for()
            capture(donor,"01-donation")
            shelter = visit("Shelter A")
            shelter.goto(root + "/app/profile")
            for key,value in dict(shelterName="TEST Pine", location="2 Test Rd", contactName="TEST Lead",
                                  district="Central", lat="51.51",lng="-0.1").items():
                shelter.locator(f"input[name={key}]").fill(value)
            click(shelter,"Save profile")
            shelter.get_by_text("Profile saved for future requests").wait_for()
            shelter.goto(root + "/app/shelter")
            shelter.wait_for_load_state("networkidle")
            click(shelter,"Submit Requirement")
            dialog = shelter.get_by_role("dialog")
            assert dialog.locator("input").first.input_value() == "TEST Pine"
            dialog.locator("textarea").first.fill("Urgently need 10 blankets tonight")
            click(shelter,"Suggest fields")
            dialog.get_by_text("Review counts",exact=False).wait_for()
            assert dialog.locator("input[type=number]").first.input_value() == "10"
            assert dialog.locator("select").last.input_value() == "critical"
            capture(shelter,"02-assistant")
            click(shelter,"Submit")
            shelter.get_by_text("TEST Pine",exact=True).first.wait_for()
            admin.goto(root + "/app/allocations")
            admin.get_by_text("1.1 km straight-line",exact=False).first.wait_for()
            capture(admin,"03-allocation")
            click(admin,"Approve & Reserve")
            admin.locator("tbody").get_by_text("TEST Pine").wait_for()
            v = visit("Volunteer A")
            click(v,"Claim Pickup")
            click(v,"Confirm Collection")
            v.get_by_text("Confirm Delivery",exact=True).wait_for()
            capture(v,"04-in-transit")
            click(v,"Confirm Delivery")
            v.get_by_text("Task History (1)").wait_for()
            shelter.reload()
            shelter.get_by_text("Fulfilled",exact=True).first.wait_for()
            capture(shelter,"05-fulfilled")
            donor.reload()
            donor.get_by_text("0 reserved · 10 delivered",exact=False).wait_for()
            capture(donor,"06-receipt")
            admin.goto(root + "/app/impact")
            admin.get_by_text("100%",exact=True).first.wait_for()
            admin.get_by_text("10 delivered",exact=True).first.wait_for()
            admin.locator(".recharts-bar-rectangle path").first.wait_for()
            capture(admin,"07-impact")
            admin.goto(root + "/app/activity")
            admin.get_by_text("Delivery completed",exact=True).wait_for()
            capture(admin,"08-audit")
            state = admin.request.get(root + "/api/state",headers={"Authorization":"Bearer Admin"}).json()
            k = state["overview"]["kpis"]
            assert (k["availableBlankets"], k["reservedBlankets"], k["deliveredBlankets"]) == (10,0,10)
            assert state["shelterRequests"][0]["blanketsDelivered"] == 10
            assert not failures
            browser.close()
    finally:
        process.terminate()
        process.wait(timeout=10)
