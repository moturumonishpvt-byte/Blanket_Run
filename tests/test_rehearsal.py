"""Run node scripts/build-rehearsal.mjs before this isolated browser test."""
import os
import sys
import subprocess
from playwright.sync_api import sync_playwright


def test_rehearsal():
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

            def visit(name, mobile=True):
                page = browser.new_page(viewport={"width":390,"height":844} if mobile else {"width":1440,"height":900})
                page.set_default_timeout(6500)
                page.on("response", observe)
                page.on("pageerror", lambda e: failures.append(str(e)))
                page.goto(url)
                click(page, name)
                page.get_by_title("Sign out", exact=True).wait_for()
                return page

            def request(page, name, qty):
                click(page, "Submit Requirement")
                fields = page.get_by_role("dialog").locator("input")
                for i, value in enumerate([name,"1 Test St",str(qty),"0"]):
                    fields.nth(i).fill(value)
                click(page, "Submit")
                page.get_by_text(name, exact=True).first.wait_for()

            admin = visit("Admin", False)
            admin.goto(root + "/app/collection-points")
            click(admin, "Add Collection Point")
            fields = admin.get_by_role("dialog").locator("input")
            fields.nth(0).fill("TEST Hub")
            fields.nth(1).fill("Test St")
            click(admin, "Create Depot")
            admin.get_by_text("TEST Hub", exact=True).first.wait_for()
            donor = visit("Donor A")
            donor.locator("input[type=number]").fill("30")
            donor.locator("button[type=submit]").click()
            donor.locator("tbody").get_by_text("TEST Hub").wait_for()
            donor.get_by_title("Sign out", exact=True).click()
            click(donor, "Donor B")
            donor.get_by_text("No donations registered yet.").wait_for()
            donor.goto(root + "/app/impact")
            donor.get_by_text("No donations registered yet.").wait_for()
            a = visit("Shelter A")
            request(a,"TEST Pine",15)
            b = visit("Shelter B")
            b.get_by_text("No requests yet.",exact=False).wait_for()
            admin.goto(root + "/app/allocations")
            click(admin, "Reject match")
            admin.get_by_text("Restore match",exact=True).wait_for()
            assert admin.get_by_role("button", name="Approve & Reserve").is_disabled()
            click(admin, "Restore match")
            click(admin, "Approve & Reserve")
            admin.locator("tbody").get_by_text("TEST Pine").wait_for()
            v = visit("Volunteer A")
            other = visit("Volunteer B")
            other.get_by_text("Claim Pickup", exact=True).wait_for()
            click(v, "Claim Pickup")
            v.get_by_text("Confirm Collection", exact=True).wait_for()
            click(other, "Claim Pickup")
            other.get_by_text("Task conflict",exact=True).wait_for()
            assert conflicts == [409]
            request(b, "TEST Elm", 7)
            a.reload()
            click(a, "Edit Requirements")
            a.get_by_role("dialog").locator("input").first.fill("8")
            click(a,"Save Changes")
            a.get_by_text("Requirement change pending admin review",exact=False).wait_for()
            admin.goto(root + "/app/reconciliation")
            admin.locator("select").select_option(index=1)
            click(admin, "Reallocate")
            admin.get_by_text("Resolved by",exact=False).first.wait_for()
            v.reload()
            click(v, "My Claimed Tasks (1)")
            click(v,"Confirm Collection")
            click(v,"Confirm Delivery")
            v.get_by_text("Task History (1)",exact=True).wait_for()
            admin.goto(root + "/app/impact")
            admin.get_by_text("Fulfilled Requests").wait_for()
            for label, count in (("Fulfilled Requests", "1"), ("Donation Receipts","1"),
                                 ("Units Donated","30"), ("Pending Deliveries","1"), ("Verified Delivered Units","8")):
                card = admin.get_by_text(label, exact=True).locator("..")
                card.get_by_text(count, exact=True).wait_for()
            admin.goto(root + "/app/volunteers")
            admin.locator("tbody").get_by_text("Volunteer A").wait_for()
            admin.goto(root + "/app/activity")
            admin.get_by_text("Delivery completed",exact=True).first.wait_for()
            assert not failures, failures
            browser.close()
    finally:
        process.terminate()
        process.wait(timeout=10)
