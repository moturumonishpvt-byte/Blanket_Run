"""Browser integration test. No network requests leave Playwright. Run from project root."""
import importlib
import json
import mimetypes
import os
import subprocess
from pathlib import Path
from urllib.parse import urlparse

import boto3
from moto import mock_aws
from playwright.sync_api import sync_playwright


def test_relief_browser(tmp_path, monkeypatch):
    # Only substitute the identity provider in a disposable test build.
    identity = tmp_path / "identity.js"
    identity.write_text("""
        export async function fetchAuthSession() {
          const role = sessionStorage.role;
          const payload = {sub:role, 'cognito:groups':[role]};
          return {tokens:{accessToken:{payload,toString:()=>role}}};
        }
        export async function fetchUserAttributes(){return {name:sessionStorage.role}}
        export async function signOut(){sessionStorage.clear()}
        export const signIn = signOut, confirmSignIn = signOut;
    """)
    subprocess.run(["node", "--input-type=module", "-e", """
        import {build} from 'vite';
        await build({
          resolve:{alias:{'aws-amplify/auth':process.argv[1]}},
          define:{'import.meta.env.VITE_API_BASE_URL':JSON.stringify('https://fixture.test/api')},
          build:{outDir:process.argv[2],emptyOutDir:false,minify:false},
        })
    """, str(identity).replace(chr(92), "/"), str(tmp_path)], check=True)
    monkeypatch.setenv("AWS_DEFAULT_REGION", "ap-southeast-2")
    monkeypatch.setenv("TABLE_NAME", "BrowserFixture")
    with mock_aws(), sync_playwright() as playwright:
        boto3.resource("dynamodb").create_table(
            TableName="BrowserFixture", BillingMode="PAY_PER_REQUEST",
            KeySchema=[dict(AttributeName="PK", KeyType="HASH"), dict(AttributeName="SK", KeyType="RANGE")],
            AttributeDefinitions=[dict(AttributeName=k, AttributeType="S") for k in ("PK","SK")])
        import backend.handler as api
        importlib.reload(api)
        browser = playwright.chromium.launch(channel=os.getenv("TEST_BROWSER", "chrome"))
        errors = []
        calls = []

        def handle(route):
            req = route.request
            url = urlparse(req.url)
            if url.hostname != "fixture.test":
                route.abort()
                return
            path = url.path
            if not path.startswith("/api/"):
                asset = tmp_path / (path[1:] if path.startswith("/assets/") else "index.html")
                route.fulfill(path=asset, content_type="text/javascript" if path.endswith(".js")
                              else mimetypes.guess_type(asset)[0] or "text/html")
                return
            group = req.headers.get("authorization", "").removeprefix("Bearer ")
            claims = {"sub":group, "cognito:groups":[group], "token_use":"access"}
            result = api.handler({"rawPath":path, "body":req.post_data, "headers":req.headers,
                                  "requestContext":{"http":{"method":req.method},
                                                    "authorizer":{"jwt":{"claims":claims}}}}, None)
            calls.append((group, req.method, path, result["statusCode"]))
            if result["statusCode"] >= 400:
                errors.append(calls[-1])
            route.fulfill(status=result["statusCode"], body=result["body"], content_type="application/json")

        def visit(group, path):
            page = browser.new_page()
            page.set_default_timeout(9000)
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.add_init_script("sessionStorage.role = " + json.dumps(group))
            page.route("**/*", handle)
            page.goto("https://fixture.test/app" + path)
            return page

        def click(name):
            page.get_by_role("button", name=name, exact=True).click()

        def fill(name, address):
            fields = page.get_by_role("dialog").locator("input")
            fields.nth(0).fill(name)
            fields.nth(1).fill(address)

        try:
            page = visit("Admins", "/collection-points")
            click("Add Collection Point")
            fill("TEST Snow", "1 Test Rd")
            click("Create Depot")
            page.get_by_text("TEST Snow", exact=True).first.wait_for()
            page.close()
            page = visit("Donors", "/donor")
            page.locator("input[type=number]").fill("30")
            page.locator("button[type=submit]").click()
            page.locator("tbody").get_by_text("TEST Snow").wait_for()
            page.close()
            page = visit("Shelters", "/shelter")
            click("Submit Requirement")
            fill("TEST Pine", "2 Test Rd")
            page.locator("input[type=number]").last.fill("0")
            click("Submit")
            page.get_by_text("TEST Pine", exact=True).first.wait_for()
            page.close()
            page = visit("Admins", "/allocations")
            click("Approve & Reserve")
            page.locator("tbody").get_by_text("TEST Pine").wait_for()
            page.close()
            page = visit("Volunteers", "/volunteer")
            click("Claim Pickup")
            click("My Claimed Tasks (1)")
            click("Confirm Collection")
            click("Confirm Delivery")
            click("Task History (1)")
            page.get_by_text("TEST Pine", exact=True).first.wait_for()
            page.close()
            page = visit("Admins", "/impact")
            page.get_by_text("15", exact=True).first.wait_for()
            assert api.compute_overview()["kpis"]["deliveredBlankets"] == 15
            page.close()
            page = visit("Shelters", "/shelter")
            click("Submit Requirement")
            fill("TEST Cedar", "3 Test Rd")
            page.locator("input[type=number]").last.fill("0")
            click("Submit")
            page.get_by_text("TEST Cedar", exact=True).first.wait_for()
            page.close()
            page = visit("Admins", "/allocations")
            click("Approve & Reserve")
            page.locator("tbody").get_by_text("TEST Cedar").wait_for()
            page.close()
            page = visit("Shelters", "/shelter")
            page.get_by_text("TEST Cedar", exact=True).first.wait_for()
            order = [r["shelterName"] for r in api.scan_prefix("REQ#")]
            page.get_by_role("button", name="Edit Requirements").nth(order.index("TEST Cedar")).click()
            page.get_by_role("dialog").locator("input").first.fill("8")
            click("Save Changes")
            page.get_by_text("Requirement change pending admin review").first.wait_for()
            page.close()
            page = visit("Admins", "/reconciliation")
            click("Release Excess Stock (7)")
            page.get_by_text("Resolved by", exact=False).first.wait_for()
            kpi = api.compute_overview()["kpis"]
            assert (kpi["availableBlankets"], kpi["reservedBlankets"], kpi["deliveredBlankets"]) == (7, 8, 15)
            assert not errors, errors
            assert all(g == "Admins" or p not in ("/api/state", "/api/overview") for g, _, p, _ in calls)
        finally:
            print(calls, errors)
            browser.close()
