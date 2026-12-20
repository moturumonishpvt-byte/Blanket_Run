"""
Blanket Run — Python Lambda & DynamoDB Cognito Auth + Transaction Tests (moto).

Run inside isolated venv:
  .\\.venv\\Scripts\\python.exe -m pytest backend\\tests\\test_handler.py -v
"""
import importlib
import json
import boto3
import pytest
from moto import mock_aws

ROLE_TO_GROUP = {
    "admin": "Admins",
    "donor": "Donors",
    "shelter": "Shelters",
    "volunteer": "Volunteers",
}


def _event(
    method: str,
    path: str,
    body=None,
    role: str = "admin",
    sub: str = "user-sub-1",
    groups=None,
    idem_key: str = None,
    extra_headers: dict = None,
):
    headers = {"content-type": "application/json"}
    if idem_key:
        headers["idempotency-key"] = idem_key
    if extra_headers:
        headers.update(extra_headers)
    resolved_groups = [ROLE_TO_GROUP[role]] if groups is None and role in ROLE_TO_GROUP else groups
    claims = {"sub": sub, "email": f"{sub}@blanketrun.test", "name": f"Test {role.title()}"}
    if resolved_groups is not None:
        claims["cognito:groups"] = resolved_groups
    return {
        "requestContext": {
            "http": {"method": method},
            "authorizer": {"jwt": {"claims": claims}},
        },
        "rawPath": path,
        "headers": headers,
        "body": json.dumps(body) if body is not None else "",
    }


@pytest.fixture
def lambda_env(monkeypatch):
    with mock_aws():
        monkeypatch.setenv("AWS_DEFAULT_REGION", "ap-southeast-2")
        monkeypatch.setenv("TABLE_NAME", "BlanketRunTableTest")
        monkeypatch.setenv("AUTH_MODE", "cognito")
        monkeypatch.setenv("ALLOWED_ORIGINS", "https://blanketrun.test")

        ddb = boto3.resource("dynamodb", region_name="ap-southeast-2")
        table = ddb.create_table(
            TableName="BlanketRunTableTest",
            KeySchema=[
                {"AttributeName": "PK", "KeyType": "HASH"},
                {"AttributeName": "SK", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "PK", "AttributeType": "S"},
                {"AttributeName": "SK", "AttributeType": "S"},
            ],
            BillingMode="PAY_PER_REQUEST",
        )
        import backend.handler as mod
        importlib.reload(mod)
        yield mod, table


def test_health_public(lambda_env):
    mod, _ = lambda_env
    res = mod.handler({"requestContext": {"http": {"method": "GET"}}, "rawPath": "/api/health"}, None)
    assert res["statusCode"] == 200
    assert json.loads(res["body"])["ok"] is True


@pytest.mark.parametrize(
    "path",
    [
        "/api/state",
        "/api/overview",
        "/api/inventory",
        "/api/shelters",
        "/api/donations",
        "/api/allocations",
        "/api/pickups",
        "/api/reconciliations",
        "/api/volunteers",
        "/api/activity",
        "/api/allocations/recommendations/req-1",
    ],
)
def test_unauthenticated_reads_return_401(lambda_env, path):
    mod, _ = lambda_env
    res = mod.handler(
        {"requestContext": {"http": {"method": "GET"}}, "rawPath": path, "headers": {"x-actor-role": "admin"}},
        None,
    )
    assert res["statusCode"] == 401


def test_unauthenticated_mutation_returns_401(lambda_env):
    mod, _ = lambda_env
    res = mod.handler(
        {"requestContext": {"http": {"method": "POST"}}, "rawPath": "/api/inventory/adjust", "headers": {"x-actor-role": "admin"}, "body": "{}"},
        None,
    )
    assert res["statusCode"] == 401


def test_missing_or_invalid_group_claims_fail_closed(lambda_env):
    mod, _ = lambda_env
    # Missing cognito:groups
    res_missing = mod.handler(_event("GET", "/api/overview", role="admin", groups=[]), None)
    assert res_missing["statusCode"] == 401
    # Unrecognized group
    res_invalid = mod.handler(_event("GET", "/api/overview", role="admin", groups=["RandomGroup"]), None)
    assert res_invalid["statusCode"] == 401
    # Malformed non-list/empty group claim
    res_malformed = mod.handler(_event("GET", "/api/overview", role="admin", groups=""), None)
    assert res_malformed["statusCode"] == 401
    # Missing sub claim
    res_no_sub = mod.handler(_event("GET", "/api/overview", role="admin", sub=""), None)
    assert res_no_sub["statusCode"] == 401


def test_donor_cannot_approve_allocations_or_read_admin_routes(lambda_env):
    mod, _ = lambda_env
    assert mod.handler(_event("POST", "/api/allocations/approve", {"shelterRequestId": "r1"}, role="donor"), None)["statusCode"] == 403
    assert mod.handler(_event("GET", "/api/overview", role="donor"), None)["statusCode"] == 403
    assert mod.handler(_event("GET", "/api/volunteers", role="donor"), None)["statusCode"] == 403


def test_volunteer_cannot_approve_allocation_403(lambda_env):
    mod, _ = lambda_env
    res = mod.handler(_event("POST", "/api/allocations/approve", {"shelterRequestId": "req-1"}, role="volunteer"), None)
    assert res["statusCode"] == 403


def test_shelter_cannot_access_other_shelter_records(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "REQ#r-own", "SK": "META", "id": "r-own", "ownerSub": "shelter-a", "shelterName": "Own", "blanketsNeeded": 10, "jacketsNeeded": 0, "blanketsAllocated": 0, "jacketsAllocated": 0, "blanketsDelivered": 0, "jacketsDelivered": 0})
    table.put_item(Item={"PK": "REQ#r-other", "SK": "META", "id": "r-other", "ownerSub": "shelter-b", "shelterName": "Other", "blanketsNeeded": 10, "jacketsNeeded": 0, "blanketsAllocated": 0, "jacketsAllocated": 0, "blanketsDelivered": 0, "jacketsDelivered": 0})

    listed = mod.handler(_event("GET", "/api/shelters", role="shelter", sub="shelter-a"), None)
    assert listed["statusCode"] == 200
    assert [r["id"] for r in json.loads(listed["body"])] == ["r-own"]

    patch_other = mod.handler(_event("PATCH", "/api/shelters/r-other", {"blanketsNeeded": 2}, role="shelter", sub="shelter-a"), None)
    assert patch_other["statusCode"] == 403

    rec_other = mod.handler(_event("GET", "/api/allocations/recommendations/r-other", role="shelter", sub="shelter-a"), None)
    assert rec_other["statusCode"] == 403


def test_volunteer_cannot_impersonate_another_volunteer(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "TASK#t1", "SK": "META", "id": "t1", "status": "open", "version": 1, "quantity": 5, "itemType": "blankets"})

    spoof = mod.handler(
        _event("POST", "/api/pickups/t1/claim", {"volunteerId": "victim-sub"}, role="volunteer", sub="vol-a"),
        None,
    )
    assert spoof["statusCode"] == 403
    assert json.loads(spoof["body"])["code"] == "IMPERSONATION_DENIED"


def test_api_gateway_bracketed_group_string_supported(lambda_env):
    mod, _ = lambda_env
    res = mod.handler(_event("GET", "/api/overview", role="admin", groups="[Admins]"), None)
    assert res["statusCode"] == 200


def test_concurrent_claim_conflict_409(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "TASK#t1", "SK": "META", "id": "t1", "status": "open", "version": 1, "quantity": 5, "itemType": "blankets"})

    first = mod.handler(_event("POST", "/api/pickups/t1/claim", {"expectedVersion": 1}, role="volunteer", sub="v1"), None)
    second = mod.handler(_event("POST", "/api/pickups/t1/claim", {"expectedVersion": 1}, role="volunteer", sub="v2"), None)
    assert first["statusCode"] == 200
    assert json.loads(first["body"])["claimedById"] == "v1"
    assert second["statusCode"] == 409


def test_inventory_cannot_go_negative_409(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "INV#i1", "SK": "META", "id": "i1", "collectionPointId": "cp1", "itemType": "blankets", "availableQuantity": 3, "reservedQuantity": 0, "totalQuantity": 3, "version": 1})

    res = mod.handler(_event("POST", "/api/inventory/adjust", {"inventoryId": "i1", "delta": -10}, role="admin"), None)
    assert res["statusCode"] == 409
    assert table.get_item(Key={"PK": "INV#i1", "SK": "META"})["Item"]["availableQuantity"] == 3


def test_allocation_insufficient_stock_409(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "CP#cp1", "SK": "META", "id": "cp1", "name": "Hub", "address": "A"})
    table.put_item(Item={"PK": "INV#i1", "SK": "META", "id": "i1", "collectionPointId": "cp1", "itemType": "blankets", "availableQuantity": 4, "reservedQuantity": 0, "totalQuantity": 4, "version": 1})
    table.put_item(Item={"PK": "REQ#r1", "SK": "META", "id": "r1", "shelterName": "Shelter", "blanketsNeeded": 10, "blanketsAllocated": 0, "blanketsDelivered": 0})

    res = mod.handler(_event("POST", "/api/allocations/approve", {"shelterRequestId": "r1", "collectionPointId": "cp1", "itemType": "blankets", "quantity": 8}, role="admin"), None)
    assert res["statusCode"] == 409
    assert json.loads(res["body"])["code"] == "INSUFFICIENT_STOCK"

    inv = table.get_item(Key={"PK": "INV#i1", "SK": "META"})["Item"]
    req = table.get_item(Key={"PK": "REQ#r1", "SK": "META"})["Item"]
    all_items = table.scan()["Items"]
    assert inv["availableQuantity"] == 4
    assert inv["reservedQuantity"] == 0
    assert inv["version"] == 1
    assert req["blanketsAllocated"] == 0
    assert not any(i["PK"].startswith("ALC#") for i in all_items)
    assert not any(i["PK"].startswith("TASK#") for i in all_items)
    assert not any(i["PK"].startswith("ACT#") for i in all_items)


def test_allocation_success_updates_records_atomically(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "CP#cp1", "SK": "META", "id": "cp1", "name": "Hub", "address": "A"})
    table.put_item(Item={"PK": "INV#i1", "SK": "META", "id": "i1", "collectionPointId": "cp1", "itemType": "blankets", "availableQuantity": 4, "reservedQuantity": 0, "totalQuantity": 4, "version": 1})
    table.put_item(Item={"PK": "REQ#r1", "SK": "META", "id": "r1", "shelterName": "Shelter", "blanketsNeeded": 10, "blanketsAllocated": 0, "blanketsDelivered": 0})

    res = mod.handler(_event("POST", "/api/allocations/approve", {"shelterRequestId": "r1", "collectionPointId": "cp1", "itemType": "blankets", "quantity": 3}, role="admin"), None)
    assert res["statusCode"] == 201

    inv = table.get_item(Key={"PK": "INV#i1", "SK": "META"})["Item"]
    req = table.get_item(Key={"PK": "REQ#r1", "SK": "META"})["Item"]
    all_items = table.scan()["Items"]
    assert inv["availableQuantity"] == 1
    assert inv["reservedQuantity"] == 3
    assert inv["version"] == 2
    assert req["blanketsAllocated"] == 3
    assert req["version"] == 1
    assert sum(1 for i in all_items if i["PK"].startswith("ALC#")) == 1
    assert sum(1 for i in all_items if i["PK"].startswith("TASK#")) == 1
    assert sum(1 for i in all_items if i["PK"].startswith("ACT#")) == 1


def test_idempotent_donation_replay(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "CP#cp1", "SK": "META", "id": "cp1", "name": "Hub", "address": "A"})
    table.put_item(Item={"PK": "INV#i1", "SK": "META", "id": "i1", "collectionPointId": "cp1", "itemType": "blankets", "availableQuantity": 5, "reservedQuantity": 0, "totalQuantity": 5, "version": 1})

    body = {"donorName": "Tester", "collectionPointId": "cp1", "itemType": "blankets", "quantity": 10}
    r1 = mod.handler(_event("POST", "/api/donations", body, role="donor", idem_key="idem-test-1"), None)
    r2 = mod.handler(_event("POST", "/api/donations", body, role="donor", idem_key="idem-test-1"), None)
    assert r1["statusCode"] == 201
    assert r2["statusCode"] == 201
    assert r2["headers"].get("X-Idempotent-Replay") == "true"
    assert table.get_item(Key={"PK": "INV#i1", "SK": "META"})["Item"]["availableQuantity"] == 15


def test_requirement_change_15_to_8_preserves_completed_delivery(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={
        "PK": "REQ#r1", "SK": "META", "id": "r1", "ownerSub": "shelter-a", "shelterName": "North Shelter",
        "blanketsNeeded": 15, "jacketsNeeded": 0, "blanketsAllocated": 15, "jacketsAllocated": 0,
        "blanketsDelivered": 4, "jacketsDelivered": 0, "status": "allocated", "version": 1,
    })
    res = mod.handler(_event("PATCH", "/api/shelters/r1", {"blanketsNeeded": 8}, role="shelter", sub="shelter-a"), None)
    assert res["statusCode"] == 200
    body = json.loads(res["body"])
    assert body["shelterRequest"]["status"] == "reconciliation_needed"
    assert body["reconciliations"][0]["excessAllocation"] == 7
    assert body["reconciliations"][0]["completedQuantity"] == 4
    assert body["reconciliations"][0]["uncommittedExcess"] == 7


@pytest.mark.parametrize(
    "path,role",
    [
        ("/api/state", "donor"),
        ("/api/state", "shelter"),
        ("/api/state", "volunteer"),
        ("/api/overview", "shelter"),
        ("/api/overview", "volunteer"),
        ("/api/allocations", "donor"),
        ("/api/allocations", "shelter"),
        ("/api/allocations", "volunteer"),
        ("/api/volunteers", "shelter"),
        ("/api/volunteers", "volunteer"),
        ("/api/activity", "donor"),
        ("/api/activity", "shelter"),
        ("/api/activity", "volunteer"),
        ("/api/inventory", "shelter"),
        ("/api/inventory", "volunteer"),
        ("/api/shelters", "donor"),
        ("/api/shelters", "volunteer"),
        ("/api/pickups", "donor"),
        ("/api/pickups", "shelter"),
        ("/api/donations", "shelter"),
        ("/api/donations", "volunteer"),
        ("/api/reconciliations", "donor"),
        ("/api/reconciliations", "volunteer"),
    ],
)
def test_unauthorized_role_blocked_on_operational_gets_403(lambda_env, path, role):
    mod, _ = lambda_env
    res = mod.handler(_event("GET", path, role=role, sub=f"{role}-1"), None)
    assert res["statusCode"] == 403


def test_cross_user_donation_and_reconciliation_isolation(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "DON#d1", "SK": "META", "id": "d1", "donorSub": "donor-a", "quantity": 5, "itemType": "blankets"})
    table.put_item(Item={"PK": "DON#d2", "SK": "META", "id": "d2", "donorSub": "donor-b", "quantity": 9, "itemType": "jackets"})

    don_res = mod.handler(_event("GET", "/api/donations", role="donor", sub="donor-a"), None)
    assert don_res["statusCode"] == 200
    assert [d["id"] for d in json.loads(don_res["body"])] == ["d1"]

    table.put_item(Item={"PK": "REQ#r-a", "SK": "META", "id": "r-a", "ownerSub": "shelter-a"})
    table.put_item(Item={"PK": "REQ#r-b", "SK": "META", "id": "r-b", "ownerSub": "shelter-b"})
    table.put_item(Item={"PK": "REC#rec-a", "SK": "META", "id": "rec-a", "shelterRequestId": "r-a"})
    table.put_item(Item={"PK": "REC#rec-b", "SK": "META", "id": "rec-b", "shelterRequestId": "r-b"})

    rec_res = mod.handler(_event("GET", "/api/reconciliations", role="shelter", sub="shelter-a"), None)
    assert rec_res["statusCode"] == 200
    assert [r["id"] for r in json.loads(rec_res["body"])] == ["rec-a"]


def test_cross_user_pickup_isolation_and_owner_guards(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "TASK#t-open", "SK": "META", "id": "t-open", "status": "open", "quantity": 5, "itemType": "blankets", "version": 1})
    table.put_item(Item={"PK": "TASK#t-b", "SK": "META", "id": "t-b", "status": "claimed", "claimedById": "vol-b", "quantity": 5, "itemType": "blankets", "version": 2})

    listed = mod.handler(_event("GET", "/api/pickups", role="volunteer", sub="vol-a"), None)
    assert listed["statusCode"] == 200
    assert [t["id"] for t in json.loads(listed["body"])] == ["t-open"]

    col_other = mod.handler(_event("POST", "/api/pickups/t-b/collect", role="volunteer", sub="vol-a"), None)
    assert col_other["statusCode"] == 403
    assert json.loads(col_other["body"])["code"] == "FORBIDDEN_OWNER"

    del_other = mod.handler(_event("POST", "/api/pickups/t-b/deliver", role="volunteer", sub="vol-a"), None)
    assert del_other["statusCode"] == 403
    assert json.loads(del_other["body"])["code"] == "FORBIDDEN_OWNER"


def test_idempotency_key_isolated_per_user(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "CP#cp1", "SK": "META", "id": "cp1", "name": "Hub", "address": "A"})
    table.put_item(Item={"PK": "INV#i1", "SK": "META", "id": "i1", "collectionPointId": "cp1", "itemType": "blankets", "availableQuantity": 0, "reservedQuantity": 0, "totalQuantity": 0, "version": 1})

    body_a = {"donorName": "Donor A", "collectionPointId": "cp1", "itemType": "blankets", "quantity": 3}
    body_b = {"donorName": "Donor B", "collectionPointId": "cp1", "itemType": "blankets", "quantity": 7}

    ra = mod.handler(_event("POST", "/api/donations", body_a, role="donor", sub="donor-a", idem_key="shared-key"), None)
    rb = mod.handler(_event("POST", "/api/donations", body_b, role="donor", sub="donor-b", idem_key="shared-key"), None)

    assert ra["statusCode"] == 201
    assert rb["statusCode"] == 201
    assert rb.get("headers", {}).get("X-Idempotent-Replay") is None
    assert json.loads(ra["body"])["donation"]["id"] != json.loads(rb["body"])["donation"]["id"]
    assert table.get_item(Key={"PK": "INV#i1", "SK": "META"})["Item"]["availableQuantity"] == 10


def test_collection_points_redact_phone_for_non_admin(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "CP#cp1", "SK": "META", "id": "cp1", "name": "Hub", "contactPhone": "+61 400 000 000"})

    vol_res = mod.handler(_event("GET", "/api/collection-points", role="volunteer", sub="vol-1"), None)
    assert "contactPhone" not in json.loads(vol_res["body"])[0]

    admin_res = mod.handler(_event("GET", "/api/collection-points", role="admin", sub="admin-1"), None)
    assert json.loads(admin_res["body"])[0]["contactPhone"] == "+61 400 000 000"


def test_reallocate_updates_all_records_atomically(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "REQ#r-src", "SK": "META", "id": "r-src", "shelterName": "Old Shelter", "blanketsNeeded": 8, "blanketsAllocated": 15, "blanketsDelivered": 4, "version": 2})
    table.put_item(Item={"PK": "REQ#r-dst", "SK": "META", "id": "r-dst", "shelterName": "New Shelter", "blanketsNeeded": 12, "blanketsAllocated": 0, "blanketsDelivered": 0, "version": 1})
    table.put_item(Item={"PK": "ALC#a-src", "SK": "META", "id": "a-src", "shelterRequestId": "r-src", "collectionPointId": "cp1", "collectionPointName": "Hub", "itemType": "blankets", "quantity": 15, "status": "approved"})
    table.put_item(Item={"PK": "TASK#t-deliv", "SK": "META", "id": "t-deliv", "shelterRequestId": "r-src", "collectionPointId": "cp1", "collectionPointName": "Hub", "itemType": "blankets", "quantity": 4, "deliveredQuantity": 4, "status": "delivered", "version": 3})
    table.put_item(Item={"PK": "TASK#t-open", "SK": "META", "id": "t-open", "shelterRequestId": "r-src", "collectionPointId": "cp1", "collectionPointName": "Hub", "itemType": "blankets", "quantity": 11, "deliveredQuantity": 0, "status": "open", "version": 1})
    table.put_item(Item={"PK": "REC#rec-1", "SK": "META", "id": "rec-1", "shelterRequestId": "r-src", "shelterName": "Old Shelter", "itemType": "blankets", "originalRequirement": 15, "updatedRequirement": 8, "existingAllocation": 15, "completedQuantity": 4, "excessAllocation": 7, "affectedTaskIds": ["t-deliv", "t-open"], "status": "pending"})

    res = mod.handler(_event("POST", "/api/reconciliations/rec-1/reallocate", {"targetShelterRequestId": "r-dst"}, role="admin"), None)
    assert res["statusCode"] == 200
    body = json.loads(res["body"])
    assert body["reconciliation"]["status"] == "resolved"
    assert body["allocation"]["collectionPointId"] == "cp1"
    assert body["task"]["quantity"] == 7

    assert table.get_item(Key={"PK": "TASK#t-deliv", "SK": "META"})["Item"]["status"] == "delivered"
    assert table.get_item(Key={"PK": "TASK#t-deliv", "SK": "META"})["Item"]["quantity"] == 4
    assert table.get_item(Key={"PK": "TASK#t-open", "SK": "META"})["Item"]["quantity"] == 4
    assert table.get_item(Key={"PK": "TASK#t-open", "SK": "META"})["Item"]["version"] == 2
    assert table.get_item(Key={"PK": "REQ#r-src", "SK": "META"})["Item"]["blanketsAllocated"] == 8
    assert table.get_item(Key={"PK": "REQ#r-dst", "SK": "META"})["Item"]["blanketsAllocated"] == 7
    assert table.get_item(Key={"PK": "ALC#a-src", "SK": "META"})["Item"]["quantity"] == 8
    assert table.get_item(Key={"PK": "ALC#a-src", "SK": "META"})["Item"]["status"] == "partially_released"


def test_reallocate_insufficient_uncommitted_stock_409(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "REQ#r-src", "SK": "META", "id": "r-src", "shelterName": "Old Shelter", "blanketsAllocated": 10, "blanketsDelivered": 4, "version": 1})
    table.put_item(Item={"PK": "REQ#r-dst", "SK": "META", "id": "r-dst", "shelterName": "New Shelter", "blanketsAllocated": 0, "blanketsDelivered": 0, "version": 1})
    table.put_item(Item={"PK": "TASK#t-open", "SK": "META", "id": "t-open", "shelterRequestId": "r-src", "itemType": "blankets", "quantity": 3, "status": "open", "version": 1})
    table.put_item(Item={"PK": "REC#rec-1", "SK": "META", "id": "rec-1", "shelterRequestId": "r-src", "shelterName": "Old Shelter", "itemType": "blankets", "existingAllocation": 10, "completedQuantity": 4, "excessAllocation": 6, "affectedTaskIds": ["t-open"], "status": "pending"})

    res = mod.handler(_event("POST", "/api/reconciliations/rec-1/reallocate", {"targetShelterRequestId": "r-dst"}, role="admin"), None)
    assert res["statusCode"] == 409
    assert json.loads(res["body"])["code"] == "INSUFFICIENT_UNCOMMITTED_STOCK"
    assert table.get_item(Key={"PK": "REC#rec-1", "SK": "META"})["Item"]["status"] == "pending"
    assert table.get_item(Key={"PK": "TASK#t-open", "SK": "META"})["Item"]["quantity"] == 3


def test_reallocate_concurrent_already_resolved_409(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "REQ#r-src", "SK": "META", "id": "r-src", "shelterName": "Old", "blanketsAllocated": 10, "version": 1})
    table.put_item(Item={"PK": "REQ#r-dst", "SK": "META", "id": "r-dst", "shelterName": "New", "blanketsAllocated": 0, "version": 1})
    table.put_item(Item={"PK": "REC#rec-1", "SK": "META", "id": "rec-1", "shelterRequestId": "r-src", "shelterName": "Old", "itemType": "blankets", "existingAllocation": 10, "completedQuantity": 0, "excessAllocation": 5, "affectedTaskIds": [], "status": "resolved"})

    res = mod.handler(_event("POST", "/api/reconciliations/rec-1/reallocate", {"targetShelterRequestId": "r-dst"}, role="admin"), None)
    assert res["statusCode"] == 409
    assert json.loads(res["body"])["code"] == "ALREADY_RESOLVED"


def test_reallocate_transaction_rollback_on_source_req_conflict(lambda_env):
    mod, table = lambda_env
    # Source REQ has only 2 allocated while REC/TASK claim 5 -> ConditionExpression on REQ#r-src fails -> whole tx rolls back!
    table.put_item(Item={"PK": "REQ#r-src", "SK": "META", "id": "r-src", "shelterName": "Old", "blanketsAllocated": 2, "blanketsDelivered": 0, "version": 1})
    table.put_item(Item={"PK": "REQ#r-dst", "SK": "META", "id": "r-dst", "shelterName": "New", "blanketsAllocated": 0, "blanketsDelivered": 0, "version": 1})
    table.put_item(Item={"PK": "TASK#t-open", "SK": "META", "id": "t-open", "shelterRequestId": "r-src", "collectionPointId": "cp1", "collectionPointName": "Hub", "itemType": "blankets", "quantity": 5, "status": "open", "version": 1})
    table.put_item(Item={"PK": "REC#rec-1", "SK": "META", "id": "rec-1", "shelterRequestId": "r-src", "shelterName": "Old", "itemType": "blankets", "existingAllocation": 5, "completedQuantity": 0, "excessAllocation": 5, "affectedTaskIds": ["t-open"], "status": "pending"})

    res = mod.handler(_event("POST", "/api/reconciliations/rec-1/reallocate", {"targetShelterRequestId": "r-dst"}, role="admin"), None)
    assert res["statusCode"] == 409
    assert json.loads(res["body"])["code"] == "RECONCILIATION_CONFLICT"

    # Everything rolled back cleanly
    assert table.get_item(Key={"PK": "REC#rec-1", "SK": "META"})["Item"]["status"] == "pending"
    assert table.get_item(Key={"PK": "TASK#t-open", "SK": "META"})["Item"]["quantity"] == 5
    assert table.get_item(Key={"PK": "REQ#r-dst", "SK": "META"})["Item"]["blanketsAllocated"] == 0
    all_items = table.scan()["Items"]
    assert not any(i["PK"].startswith("ALC#") for i in all_items)
    assert not any(i["PK"].startswith("ACT#") for i in all_items)


def test_notifications_read_and_read_all_persist(lambda_env):
    mod, table = lambda_env
    table.put_item(Item={"PK": "NTF#n1", "SK": "META", "id": "n1", "recipientRole": "volunteer", "read": False, "title": "A"})
    table.put_item(Item={"PK": "NTF#n2", "SK": "META", "id": "n2", "recipientRole": "admin", "read": False, "title": "B"})

    # Missing notification -> 404 (not fake success)
    assert mod.handler(_event("POST", "/api/notifications/missing/read", role="admin"), None)["statusCode"] == 404
    # Volunteer cannot mark admin notification read
    assert mod.handler(_event("POST", "/api/notifications/n2/read", role="volunteer"), None)["statusCode"] == 403
    # Volunteer marks own notification read
    r1 = mod.handler(_event("POST", "/api/notifications/n1/read", role="volunteer"), None)
    assert r1["statusCode"] == 200
    assert table.get_item(Key={"PK": "NTF#n1", "SK": "META"})["Item"]["read"] is True
    # Admin marks remaining read-all
    r_all = mod.handler(_event("POST", "/api/notifications/read-all", role="admin"), None)
    assert r_all["statusCode"] == 200
    assert json.loads(r_all["body"])["updatedCount"] == 1
    assert table.get_item(Key={"PK": "NTF#n2", "SK": "META"})["Item"]["read"] is True


@pytest.fixture
def relief(lambda_env):
    mod, _ = lambda_env

    def call(path, body=None, role="admin", expected=200, method=None, sub=None, key=None):
        event = _event(method or ("POST" if body is not None else "GET"), "/api/" + path,
                       body, role=role, sub=sub or role, idem_key=key)
        res = mod.handler(event, None)
        assert res["statusCode"] == expected, res["body"]
        return json.loads(res["body"])

    assert call("state")["inventory"] == []
    cp = call("collection-points", dict(name="TEST Snow", address="1 Test Rd", district="North"), expected=201)
    donation = dict(collectionPointId=cp["id"], donorName="TEST Donor", itemType="blankets", quantity=30)
    for _ in range(2):
        call("donations", donation, "donor", 201, key="once")
    assert len(call("donations", role="donor")) == 1
    assert call("donations", role="donor", sub="another") == []
    assert sum(i["availableQuantity"] for i in call("inventory")) == 30
    req = call("shelters", dict(shelterName="TEST Pine", location="Test Ave", district="North",
                               blanketsNeeded=15, urgency="critical"), "shelter", 201)
    rid = req["id"]
    match = call("allocations/recommendations/" + rid)["recommendations"][0]["candidates"][0]
    assert match["recommendedQuantity"] == 15 and match["distanceKm"] is None
    approval = dict(shelterRequestId=rid, collectionPointId=cp["id"], itemType="blankets", quantity=15)
    call("allocations/approve", {**approval, "quantity": 16}, expected=409)
    record = call("allocations/approve", approval, expected=201)
    assert record["inventory"]["reservedQuantity"] == record["inventory"]["availableQuantity"] == 15
    call("allocations/approve", approval, expected=409)
    path = "pickups/" + record["task"]["id"]
    call(path + "/claim", {"expectedVersion": 1}, "volunteer")
    call(path + "/claim", {}, "volunteer", 409, sub="other")
    return call, path, "shelters/" + rid


def test_four_roles_delivery_and_impact(relief):
    call, task, shelter = relief
    call(task + "/deliver", {}, "volunteer", 409)
    call(task + "/collect", {}, "volunteer")
    call(task + "/deliver", {}, "volunteer", key="done")
    call(task + "/deliver", {}, "volunteer", key="done")
    call(task + "/deliver", {}, "volunteer", 409)
    state = call("state")
    kpi = state["overview"]["kpis"]
    assert (kpi["availableBlankets"], kpi["reservedBlankets"], kpi["deliveredBlankets"]) == (15, 0, 15)
    assert kpi["completedDeliveriesCount"] == 1 and kpi["totalDeliveredUnits"] == 15
    assert state["allocations"][0]["status"] == "completed"
    assert sum(a["category"] == "delivery" for a in state["activityLog"]) == 1
    req = call("shelters", role="shelter")[0]
    assert req["status"] == "fulfilled" and req["blanketsDelivered"] == 15
    call(shelter, {"blanketsNeeded": 8}, "shelter", method="PATCH")
    assert call("pickups", role="volunteer")[0]["quantity"] == 15


def test_release_ledger_and_recipient(relief):
    call, task, shelter = relief
    rec = call(shelter, {"blanketsNeeded": 8}, "shelter", method="PATCH")["reconciliations"][0]
    path = "reconciliations/" + rec["id"]
    call(task + "/collect", {}, "volunteer", 409)
    call(path + "/release", {})
    call(path + "/release", {}, expected=409)
    state = call("state")
    assert state["allocations"][0]["quantity"] == state["pickupTasks"][0]["quantity"] == 8
    assert state["shelterRequests"][0]["blanketsAllocated"] == 8
    assert state["overview"]["kpis"]["availableBlankets"] == 22
    assert state["overview"]["kpis"]["reservedBlankets"] == 8
    assert not state["notifications"]
    note = call("notifications", role="volunteer")[0]
    assert call("notifications", role="volunteer", sub="second") == []
    call("notifications/" + note["id"] + "/read", {}, "volunteer", 403, sub="second")
    call("notifications/read-all", {}, "volunteer")
    assert call("notifications", role="volunteer")[0]["read"]


def test_in_transit_never_restored(relief):
    call, task, shelter = relief
    call(task + "/collect", {}, "volunteer")
    rec = call(shelter, {"blanketsNeeded": 8}, "shelter", method="PATCH")["reconciliations"][0]
    for action in ["release", "reallocate"]:
        call("reconciliations/" + rec["id"] + "/" + action, {}, expected=409)
    assert call("overview")["kpis"]["reservedBlankets"] == 15
    assert call("pickups")[0]["status"] == "collected"


def test_newer_requirement_invalidates_old_release(relief):
    call, _, shelter = relief
    rec = call(shelter, {"blanketsNeeded": 8}, "shelter", method="PATCH")["reconciliations"][0]
    call(shelter, {"blanketsNeeded": 15}, "shelter", method="PATCH")
    call("reconciliations/" + rec["id"] + "/release", {}, expected=409)
    assert call("overview")["kpis"]["reservedBlankets"] == 15


def test_invalid_quantities_and_scoping(lambda_env):
    mod, _ = lambda_env
    for value in [-1, 0, 0.1, None, True, "three"]:
        res = mod.handler(_event("POST", "/api/donations", dict(donorName="TEST", collectionPointId="test",
                                                               itemType="jackets", quantity=value)), None)
        assert res["statusCode"] == 400
    assert len({mod.scoped_idem_key({"sub": "test", "role": "admin"}, method, path, "same")
                for method in ["POST", "PATCH"] for path in ["/api/a", "/api/b"]}) == 4


def test_version_conflict_rolls_back(lambda_env):
    mod, table = lambda_env
    row = dict(PK="INV#sample", SK="META", version=1, availableQuantity=4)
    table.put_item(Item=row)
    tx = [mod.put(dict(PK="TASK#pending", SK="META"))]
    mod.revise(tx, row, availableQuantity=0)
    table.put_item(Item={**row, "version": 2, "availableQuantity": 3})
    with pytest.raises(mod.ClientError) as exc:
        mod.commit(tx, None, 200, {})
    assert exc.value.response["Error"]["Code"] == "TransactionCanceledException"
    assert mod.get_item("TASK#pending") is None
    assert mod.get_item("INV#sample")["availableQuantity"] == 3


def test_reallocate_linked_with_target_guard(relief):
    call, task, shelter = relief
    rec = call(shelter, {"blanketsNeeded": 8}, "shelter", method="PATCH")["reconciliations"][0]
    move = "reconciliations/" + rec["id"] + "/reallocate"
    target = call("shelters", dict(shelterName="TEST Elm", location="Test", blanketsNeeded=6), "shelter", 201)
    args = {"targetShelterRequestId": target["id"]}
    call(move, args, expected=409)
    assert call("pickups")[0]["quantity"] == 15
    call("shelters/" + target["id"], {"blanketsNeeded": 7}, "shelter", method="PATCH")
    for _ in range(2):
        assert call(move, args, key="move")["task"]["quantity"] == 7
    assert sorted(t["quantity"] for t in call("pickups")) == [7, 8]
    assert sorted(a["quantity"] for a in call("allocations")) == [7, 8]
    assert call("overview")["kpis"]["reservedBlankets"] == 15
    call(task + "/collect", {"expectedVersion": 2}, "volunteer", 409)


def test_proposal_rejection_and_token_type(lambda_env):
    mod, table = lambda_env
    event = _event("GET", "/api/state")
    event["requestContext"]["authorizer"]["jwt"]["claims"]["token_use"] = "id"
    assert mod.handler(event, None)["statusCode"] == 401
    table.put_item(Item=dict(PK="ALC#p", SK="META", status="proposed"))
    event = _event("POST", "/api/allocations/p/reject", {})
    assert mod.handler(event, None)["statusCode"] == 200
    assert mod.handler(event, None)["statusCode"] == 409
    assert mod.get_item("ALC#p")["status"] == "released"


def test_jackets_and_interleaved_claims(lambda_env, monkeypatch):
    """Force both claims to read the same open version before the first commit."""
    mod, table = lambda_env

    def submit(path, role, body, status=201):
        result = mod.handler(_event("POST", "/api/" + path, body, role=role, sub=role), None)
        assert result["statusCode"] == status, result["body"]
        return json.loads(result["body"])

    depot = submit("collection-points", "admin", dict(name="TEST Ice", address="1 Test", district="North",
                                                     lat=51.5, lng=-0.1))
    item = dict(collectionPointId=depot["id"], quantity=4, itemType="jackets")
    submit("donations", "donor", dict(item, donorName="TEST J"))
    req = submit("shelters", "shelter", dict(shelterName="TEST Frost", location="2 Test", district="North",
                                             jacketsNeeded=4, lat=51.51, lng=-0.1))
    rec = mod.handler(_event("GET", "/api/allocations/recommendations/" + req["id"]), None)
    candidate = json.loads(rec["body"])["recommendations"][1]["candidates"][0]
    assert 1 < candidate["distanceKm"] < 1.2
    task = submit("allocations/approve", "admin", dict(item, shelterRequestId=req["id"]))["task"]
    path = "pickups/" + task["id"]
    original = mod.commit
    winner = []

    def interleave(tx, key, status, result):
        monkeypatch.setattr(mod, "commit", original)
        winner.append(submit(path + "/claim", "volunteer", {"expectedVersion": 1}, 200))
        original(tx, key, status, result)

    monkeypatch.setattr(mod, "commit", interleave)
    loser = mod.handler(_event("POST", "/api/" + path + "/claim", {"expectedVersion": 1},
                               role="volunteer", sub="other"), None)
    assert loser["statusCode"] == 409
    assert len(winner) == 1 and mod.get_item(task["PK"])["claimedById"] == "volunteer"
    submit(path + "/collect", "volunteer", {}, 200)
    submit(path + "/deliver", "volunteer", {}, 200)
    kpi = mod.compute_overview()["kpis"]
    assert (kpi["reservedJackets"], kpi["deliveredJackets"], kpi["deliveredBlankets"]) == (0, 4, 0)
    assert mod.get_item(req["PK"])["status"] == "fulfilled"


def test_recommendation_decision_preserves_stock(relief):
    call, _, _ = relief
    depot = call("collection-points")[0]
    req = call("shelters", dict(shelterName="TEST Elm", location="Test", blanketsNeeded=4), "shelter", 201)
    selection = dict(shelterRequestId=req["id"], collectionPointId=depot["id"], itemType="blankets")
    review = dict(selection, expectedVersion=req["version"], dismiss=True)
    call("allocations/review", review, "donor", 403)
    call("allocations/review", review)
    call("allocations/approve", dict(selection, quantity=4), expected=409)
    assert call("overview")["kpis"]["availableBlankets"] == 15
    assert len(call("pickups")) == 1
    call("allocations/review", dict(review, dismiss=False), expected=409)
    call("allocations/review", dict(selection, expectedVersion=2, dismiss=False))
    call("allocations/approve", dict(selection, quantity=4), expected=201)
    assert call("overview")["kpis"]["availableBlankets"] == 11


def test_profile_scope_and_replay(lambda_env):
    api, _ = lambda_env
    body = dict(shelterName="TEST", district="East", location="Test Rd", contactName="Test", expectedVersion=0)
    def call(role, sub, method="GET", key=None):
        return api.handler(_event(method, "/api/profile", body if method=="PATCH" else None,
                                  role=role, sub=sub, idem_key=key), None)
    assert call("donor","one")["statusCode"] == 403
    for _ in range(2):
        assert json.loads(call("shelter","one","PATCH","same")["body"])["version"] == 1
    assert call("shelter","one","PATCH")["statusCode"] == 409
    assert json.loads(call("shelter","two")["body"]) == {"version":0}
    assert len(api.scan_prefix("ACT#")) == 1


def test_assistant_read_only_and_ambiguity(lambda_env):
    api, table = lambda_env
    def call(text, role="shelter"):
        return api.handler(_event("POST","/api/shelters/extract",{"text":text},role=role),None)
    assert call("10 blankets","donor")["statusCode"] == 403
    for bad in ["3.5 blankets", "no 2 jackets", "5-8 blankets", "jackets", "2 blankets or 3 blankets"]:
        assert call(bad)["statusCode"] == 400
    data = json.loads(call("Urgently need 25 blankets and ten jackets tonight")["body"])
    assert (data["blanketsNeeded"],data["jacketsNeeded"],data["urgency"]) == (25,10,"critical")
    assert table.scan()["Count"] == 0


def test_receipt_transfer_delivery(relief):
    call, task, shelter = relief
    rec = call(shelter, {"blanketsNeeded":8}, "shelter", method="PATCH")["reconciliations"][0]
    dest = call("shelters",dict(location="Test Rd",shelterName="TEST Elm",blanketsNeeded=7),"shelter",201)
    move = call("reconciliations/"+rec["id"]+"/reallocate",dict(targetShelterRequestId=dest["id"]))
    for route in (task, "pickups/"+move["task"]["id"]):
        call(route+"/claim",{},"volunteer") if route != task else None
        call(route+"/collect",{},"volunteer")
        call(route+"/deliver",{},"volunteer")
    receipt = call("donations",role="donor")[0]
    assert receipt["allocatedQuantity"] == receipt["deliveredQuantity"] == 15


def test_fifo_and_release(relief):
    call, _, shelter = relief
    cp = call("collection-points")[0]["id"]
    call("donations", dict(donorName="TEST B",collectionPointId=cp,quantity=20,itemType="blankets"),
         "donor",201,sub="second")
    rec = call(shelter, {"blanketsNeeded":8}, "shelter", method="PATCH")["reconciliations"][0]
    call("reconciliations/"+rec["id"]+"/release",{})
    assert call("donations",role="donor")[0]["allocatedQuantity"] == 8
    dest = call("shelters",dict(location="Test Rd",shelterName="TEST Elm",blanketsNeeded=30),"shelter",201)
    call("allocations/approve", dict(shelterRequestId=dest["id"],collectionPointId=cp,itemType="blankets",quantity=30),expected=201)
    assert call("donations",role="donor")[0]["allocatedQuantity"] == 30
    assert call("donations",role="donor",sub="second")[0]["allocatedQuantity"] == 8


def test_expiry_and_notification_replay(lambda_env):
    api, table = lambda_env
    event = _event("GET","/api/state")
    event["requestContext"]["authorizer"]["jwt"]["claims"]["exp"] = "1"
    assert api.handler(event,None)["statusCode"] == 401
    table.put_item(Item=dict(PK="NTF#a",SK="META",recipientRole="admin",read=False))
    read_all = _event("POST","/api/notifications/read-all",{},idem_key="first")
    assert api.handler(read_all,None)["statusCode"] == 200
    table.put_item(Item=dict(PK="NTF#b",SK="META",recipientRole="admin",read=False))
    assert api.handler(read_all,None)["statusCode"] == 200
    assert api.get_item("NTF#b")["read"] is False
