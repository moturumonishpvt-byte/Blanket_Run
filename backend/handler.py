"""
Blanket Run — AWS Lambda + API Gateway + DynamoDB handler.

Authoritative cloud API for src/lib/api.ts. The separate Node server is for development.

DynamoDB single-table layout (TABLE_NAME env var):
  PK: "CP#<id>", "INV#<id>", "REQ#<id>", "ALC#<id>", "TASK#<id>",
      "REC#<id>", "DON#<id>", "VOL#<id>", "ACT#<iso>#<id>", "NTF#<id>",
      "IDEM#<key>" (with TTL attribute `ttl`)
  SK: "META"

Concurrency & Integrity Guarantees:
  - Validate state, available stock and demand against consistent reads.
  - Condition transactional replacements on the version read for each record.
  - Multi-record mutations (donation+inventory, allocation approve, delivery confirm,
    reconciliation release, reconciliation reallocate) execute via DynamoDB
    transact_write_items so partial writes roll back atomically.
  - Duplicate POST requests with the same Idempotency-Key replay the stored response
    without mutating inventory or creating duplicate tasks.
  - Completed deliveries are immutable and never cancelled by requirement changes.
  - Roles come exclusively from verified API Gateway JWT claims.
"""
import json
import re
from collections import Counter
import math
import os
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Optional

import boto3
from boto3.dynamodb.conditions import Attr
from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError

TABLE_NAME = os.environ.get("TABLE_NAME", "BlanketRunTable")
AUTH_MODE = os.environ.get("AUTH_MODE", "cognito")  # "cognito" | "demo-header"
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if o.strip()
]
IDEMPOTENCY_TTL_SECONDS = 86400
VALID_ROLES = {"admin", "donor", "shelter", "volunteer"}
GROUP_TO_ROLE = {
    "Admins": "admin",
    "Donors": "donor",
    "Shelters": "shelter",
    "Volunteers": "volunteer",
}
ROLE_PRIORITY = ("admin", "shelter", "volunteer", "donor")
VALID_ITEMS = {"blankets", "jackets"}
VALID_URGENCY = {"critical", "high", "medium", "low"}

dynamodb = boto3.resource("dynamodb")
dynamodb_client = boto3.client("dynamodb")
table = dynamodb.Table(TABLE_NAME)
serializer = TypeSerializer()


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def to_ddb_item(py_obj: dict[str, Any]) -> dict[str, Any]:
    clean = json.loads(json.dumps(py_obj, cls=DecimalEncoder), parse_float=Decimal)
    return {k: serializer.serialize(v) for k, v in clean.items()}


def to_ddb_val(val: Any) -> dict[str, Any]:
    return serializer.serialize(Decimal(str(val)) if isinstance(val, float) else val)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def make_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex}"


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 1)


def get_cors_origin(event: dict) -> str:
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    origin = headers.get("origin", "")
    if origin in ALLOWED_ORIGINS or "*" in ALLOWED_ORIGINS:
        return origin or (ALLOWED_ORIGINS[0] if ALLOWED_ORIGINS else "")
    return ALLOWED_ORIGINS[0] if ALLOWED_ORIGINS else ""


def response(event: dict, status: int, body: Any, extra_headers: Optional[dict] = None):
    headers = {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": get_cors_origin(event),
        "Vary": "Origin",
        "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
        "Access-Control-Allow-Headers": (
            "Content-Type,Authorization,Idempotency-Key,X-Idempotency-Key"
        ),
    }
    if extra_headers:
        headers.update(extra_headers)
    return {
        "statusCode": status,
        "headers": headers,
        "body": json.dumps(body, cls=DecimalEncoder),
    }


def parse_cognito_groups(raw_groups: Any) -> list[str]:
    """Parse API Gateway HTTP API / Cognito `cognito:groups` claim safely.

    API Gateway v2 may pass a list (`['Admins']`) or a serialized bracketed
    string (`'[Admins]'` or `'[Admins Donors]'`). Malformed values return [].
    """
    if isinstance(raw_groups, list):
        return [str(g).strip() for g in raw_groups if isinstance(g, str) and g.strip()]
    if isinstance(raw_groups, str):
        text = raw_groups.strip()
        if not text:
            return []
        if text.startswith("[") and text.endswith("]"):
            inner = text[1:-1].strip()
            if not inner:
                return []
            # Handle both JSON-style ["Admins"] and space/comma-separated [Admins Donors]
            try:
                parsed = json.loads(text)
                if isinstance(parsed, list):
                    return [str(g).strip() for g in parsed if isinstance(g, str) and g.strip()]
            except json.JSONDecodeError:
                pass
            return [part.strip().strip('"').strip("'") for part in inner.replace(",", " ").split() if part.strip()]
        return [part.strip() for part in text.split(",") if part.strip()]
    return []


def resolve_actor(event: dict, body: dict) -> dict:
    """Resolve authenticated identity from verified Cognito JWT claims only.

    Production always fails closed:
      - Requires API Gateway JWT authorizer claims with non-empty `sub`.
      - Resolves role exclusively from `cognito:groups`.
      - Never trusts `X-Actor-Role`, `X-Actor-Name`, `actorRole`, or `actorName`.
    """
    claims = (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
    )
    if (not isinstance(claims, dict) or not claims or claims.get("token_use", "access") != "access"
            or ("exp" in claims and (not str(claims["exp"]).isdigit() or int(claims["exp"]) <= time.time()))):
        return {"authenticated": False, "sub": None, "role": None, "groups": [], "name": None}

    sub = str(claims.get("sub") or "").strip()
    if not sub:
        return {"authenticated": False, "sub": None, "role": None, "groups": [], "name": None}

    groups = parse_cognito_groups(claims.get("cognito:groups"))
    matched_roles = {GROUP_TO_ROLE[g] for g in groups if g in GROUP_TO_ROLE}
    if not matched_roles:
        return {"authenticated": False, "sub": sub, "role": None, "groups": groups, "name": None}

    role = next((r for r in ROLE_PRIORITY if r in matched_roles), None)
    display_name = str(
        claims.get("name") or claims.get("email") or claims.get("username") or sub
    ).strip()
    return {
        "authenticated": True,
        "sub": sub,
        "role": role,
        "roles": sorted(matched_roles),
        "groups": groups,
        "email": str(claims.get("email") or "").strip(),
        "name": display_name,
    }


def require_role(event: dict, actor: dict, allowed: set[str]):
    if not actor.get("authenticated") or not actor.get("role") or not actor.get("sub"):
        return response(event, 401, {"error": "Authentication required."})
    if actor["role"] not in allowed:
        return response(
            event,
            403,
            {
                "code": "FORBIDDEN_ROLE",
                "error": f"Forbidden: role '{actor['role']}' cannot access this operation.",
            },
        )
    return None


def get_idempotency_key(event: dict) -> Optional[str]:
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    key = headers.get("idempotency-key") or headers.get("x-idempotency-key")
    return key.strip() if isinstance(key, str) and key.strip() else None


def scoped_idem_key(actor: dict, method: str, path: str, raw_key: Optional[str]) -> Optional[str]:
    """Scope idempotency keys per authenticated user, method, and route to prevent cross-user replay leaks."""
    if not raw_key or not actor.get("sub"):
        return None
    import hashlib
    scope = json.dumps([actor["sub"], actor["role"], method, path, raw_key])
    return hashlib.sha256(scope.encode()).hexdigest()


def get_cached_idempotency(key: Optional[str]):
    if not key:
        return None
    item = table.get_item(ConsistentRead=True, Key={"PK": f"IDEM#{key}", "SK": "META"}).get("Item")
    if not item:
        return None
    return int(item["statusCode"]), json.loads(item["payloadJson"])


def idem_put_tx(key: str, status: int, payload: Any) -> dict:
    return {
        "Put": {
            "TableName": TABLE_NAME,
            "Item": to_ddb_item(
                {
                    "PK": f"IDEM#{key}",
                    "SK": "META",
                    "statusCode": status,
                    "payloadJson": json.dumps(payload, cls=DecimalEncoder),
                    "createdAt": now_iso(),
                    "ttl": int(time.time()) + IDEMPOTENCY_TTL_SECONDS,
                }
            ),
            "ConditionExpression": "attribute_not_exists(PK)",
        }
    }


def activity_put_tx(actor: dict, action: str, category: str, entity_type: str, entity_id: str, summary: str) -> dict:
    ts = now_iso()
    act_id = make_id("act")
    return {
        "Put": {
            "TableName": TABLE_NAME,
            "Item": to_ddb_item(
                {
                    "PK": f"ACT#{ts}#{act_id}",
                    "SK": "META",
                    "id": act_id,
                    "actor": actor.get("name", "System"),
                    "actorRole": actor.get("role", "system"),
                    "action": action,
                    "category": category,
                    "entityType": entity_type,
                    "entityId": entity_id,
                    "summary": summary,
                    "timestamp": ts,
                    "isDemo": False,
                }
            ),
        }
    }


def scan_prefix(prefix: str) -> list[dict]:
    items: list[dict] = []
    kwargs = {"ConsistentRead": True, "FilterExpression": Attr("PK").begins_with(prefix)}
    while True:
        res = table.scan(**kwargs)
        items.extend(res.get("Items", []))
        if "LastEvaluatedKey" not in res:
            break
        kwargs["ExclusiveStartKey"] = res["LastEvaluatedKey"]
    return items


def get_item(pk: str) -> Optional[dict]:
    return table.get_item(ConsistentRead=True, Key={"PK": pk, "SK": "META"}).get("Item")


def compute_overview() -> dict:
    inv = scan_prefix("INV#")
    cps = scan_prefix("CP#")
    reqs = scan_prefix("REQ#")
    alcs = scan_prefix("ALC#")
    tasks = scan_prefix("TASK#")
    recs = scan_prefix("REC#")
    acts = sorted(scan_prefix("ACT#"), key=lambda x: x.get("timestamp", ""), reverse=True)

    def sum_inv(item_type: str, field: str) -> int:
        return sum(int(i.get(field, 0)) for i in inv if i.get("itemType") == item_type)

    pending_alcs = [a for a in alcs if a.get("status") == "proposed"]
    pending_recs = [r for r in recs if r.get("status") == "pending"]
    active_reqs = [r for r in reqs if r.get("status") != "fulfilled"]
    active_tasks = [t for t in tasks if t.get("status") in {"open", "claimed", "collected"}]
    delivered_tasks = [t for t in tasks if t.get("status") == "delivered"]

    inv_by_point = []
    for cp in cps:
        bl = next((i for i in inv if i.get("collectionPointId") == cp["id"] and i.get("itemType") == "blankets"), {})
        jk = next((i for i in inv if i.get("collectionPointId") == cp["id"] and i.get("itemType") == "jackets"), {})
        b_av, b_rs = int(bl.get("availableQuantity", 0)), int(bl.get("reservedQuantity", 0))
        j_av, j_rs = int(jk.get("availableQuantity", 0)), int(jk.get("reservedQuantity", 0))
        inv_by_point.append(
            {
                "collectionPointId": cp["id"],
                "name": cp["name"],
                "shortName": cp["name"].split(" ")[0],
                "district": cp.get("district", ""),
                "blanketsAvailable": b_av,
                "blanketsReserved": b_rs,
                "jacketsAvailable": j_av,
                "jacketsReserved": j_rs,
                "availableTotal": b_av + j_av,
                "reservedTotal": b_rs + j_rs,
            }
        )

    demand_by_shelter = [
        {
            "id": r["id"],
            "name": r["shelterName"],
            "shortName": r["shelterName"].split(" ")[0],
            "urgency": r.get("urgency", "medium"),
            "blanketsRemaining": max(0, int(r.get("blanketsNeeded", 0)) - int(r.get("blanketsAllocated", 0))),
            "jacketsRemaining": max(0, int(r.get("jacketsNeeded", 0)) - int(r.get("jacketsAllocated", 0))),
            "delivered": int(r.get("blanketsDelivered", 0)) + int(r.get("jacketsDelivered", 0)),
            "allocated": int(r.get("blanketsAllocated", 0)) + int(r.get("jacketsAllocated", 0)),
            "needed": int(r.get("blanketsNeeded", 0)) + int(r.get("jacketsNeeded", 0)),
        }
        for r in active_reqs
    ]

    d_b = sum_inv("blankets", "deliveredQuantity")
    d_j = sum_inv("jackets", "deliveredQuantity")
    return {
        "kpis": {
            "availableBlankets": sum_inv("blankets", "availableQuantity"),
            "reservedBlankets": sum_inv("blankets", "reservedQuantity"),
            "deliveredBlankets": d_b,
            "availableJackets": sum_inv("jackets", "availableQuantity"),
            "reservedJackets": sum_inv("jackets", "reservedQuantity"),
            "deliveredJackets": d_j,
            "activeShelterRequests": len(active_reqs),
            "activePickupTasks": len(active_tasks),
            "pendingApprovalsCount": len(pending_alcs),
            "reconciliationAlertsCount": len(pending_recs),
            "completedDeliveriesCount": len(delivered_tasks),
            "totalDeliveredUnits": d_b + d_j,
        },
        "inventoryByPoint": inv_by_point,
        "demandByShelter": demand_by_shelter,
        "pendingAllocations": pending_alcs,
        "pendingReconciliations": pending_recs,
        "recentActivity": acts[:8],
        "recentPickups": tasks[:6],
    }


def request_status(row):
    pairs = [(row.get(k + "Needed", 0), row.get(k + "Allocated", 0),
              row.get(k + "Delivered", 0)) for k in VALID_ITEMS]
    if any(a > max(n, d) for n, a, d in pairs):
        return "reconciliation_needed"
    if all(d >= n for n, a, d in pairs):
        return "fulfilled"
    if all(a >= n for n, a, d in pairs):
        return "allocated"
    return "partially_allocated" if any(a for n, a, d in pairs) else "open"


def put(row):
    return {"Put": {"TableName": TABLE_NAME, "Item": to_ddb_item(row),
                    "ConditionExpression": "attribute_not_exists(PK)"}}


def revise(tx, row, **changes):
    """Replace the snapshot only if no writer has advanced it."""
    new = {**row, **changes, "version": row.get("version", 0) + 1}
    if row["PK"].startswith("REQ#"):
        new.update(status=request_status(new), updatedAt=now_iso())
    entry = put(new)
    op = entry["Put"]
    op["ExpressionAttributeNames"] = {"#v": "version"}
    op["ConditionExpression"] = "attribute_exists(PK) AND attribute_not_exists(#v)"
    if "version" in row:
        op["ConditionExpression"] = "#v = :old"
        op["ExpressionAttributeValues"] = {":old": to_ddb_val(row["version"])}
    tx.append(entry)
    return new


def visible(n, actor):
    return n.get("recipientRole") == actor["role"] and n.get("recipientSub", actor["sub"]) == actor["sub"]


def alert(task, message):
    key = make_id("ntf")
    return put({"PK": f"NTF#{key}", "SK": "META", "id": key, "recipientRole": "volunteer",
                "recipientSub": task["claimedById"], "title": "Pickup adjustment",
                "message": message, "read": False, "timestamp": now_iso(), "isDemo": False})


def commit(tx, key, status, result):
    if key:
        tx.append(idem_put_tx(key, status, result))
    if len(tx) > 100:
        raise ValueError("Transaction too large")
    dynamodb_client.transact_write_items(TransactItems=tx)


def handler(event, context):
    try:
        return dispatch(event)
    except ClientError as exc:
        if exc.response["Error"]["Code"] in {"TransactionCanceledException", "ConditionalCheckFailedException"}:
            return response(event, 409, {"code": "RECONCILIATION_CONFLICT", "error": "Record changed. Refresh and retry."})
        print("DynamoDB operation failed", exc.response["Error"]["Code"])
        return response(event, 503, {"error": "Storage unavailable."})
    except (TypeError, ValueError, OverflowError):
        return response(event, 400, {"error": "Invalid input or operation exceeds the transaction limit."})


def extract_request(text):
    """English quantity grammar and multinomial naive Bayes urgency suggestion."""
    examples = {
        "critical": "emergency urgent urgently immediately now tonight freezing critical immediate life threatening",
        "high": "today tomorrow soon priority high rapidly cold arriving displaced",
        "medium": "regular standard normal scheduled medium week routine",
        "low": "optional later flexible low spare future month whenever",
    }
    words = re.findall(r"[a-z]+", text.lower())
    vocabulary = set(" ".join(examples.values()).split())
    cues = [w for w in words if w in vocabulary]
    scores = {}
    for level, corpus in examples.items():
        counts = Counter(corpus.split())
        scores[level] = sum(math.log((counts[w] + 1) / (len(vocabulary) + sum(counts.values()))) for w in cues)
    urgency = max(scores, key=scores.get) if cues else "medium"
    if re.search(r"\b(?:not|no)\s+(?:an?\s+)?(?:urgent|emergency|rush|priority)", text, re.I):
        urgency = "low"
    units = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split()
    normalized = re.sub(r"\b(" + "|".join(units) + r")\b", lambda m: str(units.index(m[0])), text.lower())
    if re.search(r"\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)[ -]+(?:one|two|three|four|five|six|seven|eight|nine|ten|and)\b", text, re.I):
        raise ValueError("Use digits for compound amounts")
    if re.search(r"[+-]\s*\d|\d[.,/-]\d|\d+\s+(?:to|or)\s+\d|\b(?:no|without|not)\s+\d", normalized):
        raise ValueError("Ambiguous quantity")
    result = {"urgency": urgency, "cues": cues, "blanketsNeeded": 0, "jacketsNeeded": 0}
    for item in VALID_ITEMS:
        noun = item[:-1] + r"s?\b"
        amounts = re.findall(r"\b(\d+)\s+(?:(?:warm|winter|woolen|thermal|heavy)\s+)*" + noun, normalized)
        amounts += re.findall(r"\b" + noun + r"\s*[:x=]\s*(\d+)\b", normalized)
        if len(amounts) > 1 or (re.search(r"\b" + noun, normalized) and not amounts):
            raise ValueError("Unclear count")
        if amounts:
            result[item + "Needed"] = int(amounts[0])
    if not 0 < result["blanketsNeeded"] + result["jacketsNeeded"] <= 2**31 - 1:
        raise ValueError("Missing quantity")
    return result


def update_receipts(tx, portions, operation):
    """Amounts follow allocations. One conditional write per affected receipt."""
    for key, quantity in portions.items():
        row = get_item("DON#" + key)
        if not row or quantity <= 0:
            raise ValueError("Invalid receipt")
        allocated = row["allocatedQuantity"]
        delivered = row["deliveredQuantity"]
        adjusted = row.get("adjustedQuantity", 0)
        if operation == "reserve":
            allocated += quantity
        elif operation == "release":
            allocated -= quantity
        elif operation == "deliver":
            delivered += quantity
        elif operation == "adjust":
            adjusted += quantity
        if not 0 <= delivered <= allocated <= row["quantity"] - adjusted:
            raise ValueError("Receipt mismatch")
        status = ("delivered" if delivered == row["quantity"] else
                  "allocated" if allocated == row["quantity"] else
                  "partially_allocated" if allocated else "registered")
        revise(tx, row, allocatedQuantity=allocated, deliveredQuantity=delivered,
               adjustedQuantity=adjusted, status=status)


def assign_receipts(tx, stock, qty, operation):
    portions = {}
    rows = [r for r in scan_prefix("DON#") if r.get("tracked") and
            r["collectionPointId"] == stock["collectionPointId"] and r["itemType"] == stock["itemType"]]
    for row in sorted(rows, key=lambda r: (r["createdAt"], r["id"])):
        free = row["quantity"] - row["allocatedQuantity"] - row.get("adjustedQuantity", 0)
        if free > 0 and qty:
            portions[row["id"]] = min(qty, free)
            qty -= portions[row["id"]]
    update_receipts(tx, portions, operation)
    return portions


def dispatch(event):
    method = (
        event.get("requestContext", {}).get("http", {}).get("method")
        or event.get("httpMethod", "GET")
    ).upper()
    path = event.get("rawPath") or event.get("path", "/")
    if method == "OPTIONS":
        return response(event, 204, {})

    try:
        body = json.loads(event.get("body") or "{}")
        if not isinstance(body, dict):
            return response(event, 400, {"error": "JSON body must be an object."})
    except json.JSONDecodeError:
        return response(event, 400, {"error": "Invalid JSON payload."})

    # Public health check — ONLY unauthenticated endpoint
    if path == "/api/health" and method == "GET":
        return response(event, 200, {"ok": True, "service": "blanket-run-lambda", "table": TABLE_NAME, "authMode": "cognito"})

    # All other endpoints require verified Cognito JWT claims (`sub` + recognized `cognito:groups`)
    actor = resolve_actor(event, body)
    if not actor.get("authenticated") or not actor.get("role") or not actor.get("sub"):
        return response(event, 401, {"error": "Authentication required."})

    for name in ("quantity", "delta", "blanketsNeeded", "jacketsNeeded", "capacity", "expectedVersion", "matchScore"):
        if name in body:
            value = body[name]
            if type(value) is not int or abs(value) > 2**31 - 1 or (value < 0 and name != "delta"):
                return response(event, 400, {"error": f"Invalid integer for {name}."})
    for name, limit in (("lat", 90), ("lng", 180)):
        if name in body and (type(body[name]) not in (int, float) or not -limit <= body[name] <= limit):
            return response(event, 400, {"error": "Invalid coordinates."})
    if "urgency" in body and body["urgency"] not in VALID_URGENCY:
        return response(event, 400, {"error": "Invalid urgency."})
    if path == "/api/notifications" and method == "GET":
        return response(event, 200, sorted([n for n in scan_prefix("NTF#") if visible(n, actor)],
                                          key=lambda n: n.get("timestamp", ""), reverse=True))

    if method in {"POST", "PATCH"}:
        for name in ("donorName", "name", "address", "shelterName", "location", "district"):
            if name in body and (not isinstance(body[name], str) or not body[name].strip()):
                return response(event, 400, {"error": f"Invalid {name}."})

    if path == "/api/shelters/extract" and method == "POST":
        err = require_role(event, actor, {"shelter", "admin"})
        if err:
            return err
        text = body.get("text")
        if not isinstance(text, str) or len(text) > 1000:
            return response(event, 400, {"error": "Use up to 1000 characters."})
        try:
            return response(event, 200, extract_request(text))
        except ValueError:
            return response(event, 400, {"error": "Use one clear count per item, such as 10 blankets and 4 jackets."})

    if path == "/api/profile" and method in {"GET", "PATCH"}:
        err = require_role(event, actor, {"shelter"})
        if err:
            return err
        pk = "PROFILE#" + actor["sub"]
        previous = get_item(pk)
        if method == "GET":
            return response(event, 200, previous or {"version": 0})
        key = scoped_idem_key(actor, method, path, get_idempotency_key(event))
        cached = get_cached_idempotency(key)
        if cached:
            return response(event, cached[0], cached[1])
        if body.get("expectedVersion") != (previous or {}).get("version", 0):
            return response(event, 409, {"error": "Profile changed. Refresh first."})
        values = {}
        for field in ("shelterName", "location", "district", "contactName", "contactPhone"):
            value = body.get(field, "")
            if not isinstance(value, str) or len(value) > 200 or (field != "contactPhone" and not value.strip()):
                return response(event, 400, {"error": f"Check {field}."})
            values[field] = value.strip()
        if ("lat" in body) != ("lng" in body):
            return response(event, 400, {"error": "Enter both coordinates."})
        values.update(lat=body.get("lat"), lng=body.get("lng"))
        tx = [activity_put_tx(actor, "Shelter profile saved", "system", "profile", actor["sub"], "Contact details updated.")]
        if previous:
            result = revise(tx, previous, **values)
        else:
            result = dict(values, PK=pk, SK="META", version=1)
            tx.append(put(result))
        commit(tx, key, 200, result)
        return response(event, 200, result)

    # Read endpoints (protected by role and owner scoping)
    if path == "/api/state" and method == "GET":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        return response(
            event,
            200,
            {
                "meta": {"isDemo": False, "demoLabel": "AWS DynamoDB", "lastResetAt": now_iso()},
                "collectionPoints": scan_prefix("CP#"),
                "inventory": scan_prefix("INV#"),
                "volunteers": scan_prefix("VOL#"),
                "shelterRequests": scan_prefix("REQ#"),
                "donations": scan_prefix("DON#"),
                "allocations": scan_prefix("ALC#"),
                "pickupTasks": scan_prefix("TASK#"),
                "reconciliations": scan_prefix("REC#"),
                "activityLog": sorted(scan_prefix("ACT#"), key=lambda x: x.get("timestamp", ""), reverse=True),
                "notifications": [n for n in scan_prefix("NTF#") if visible(n, actor)],
                "overview": compute_overview(),
            },
        )
    if path == "/api/overview" and method == "GET":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        return response(event, 200, compute_overview())
    if path == "/api/collection-points" and method == "GET":
        cps = scan_prefix("CP#")
        if actor["role"] != "admin":
            cps = [{k: v for k, v in cp.items() if k != "contactPhone"} for cp in cps]
        return response(event, 200, cps)
    if path == "/api/inventory" and method == "GET":
        err = require_role(event, actor, {"admin", "donor"})
        if err:
            return err
        return response(event, 200, scan_prefix("INV#"))
    if path == "/api/shelters" and method == "GET":
        err = require_role(event, actor, {"admin", "shelter"})
        if err:
            return err
        items = scan_prefix("REQ#")
        if actor["role"] == "shelter":
            items = [i for i in items if i.get("ownerSub") == actor["sub"]]
        return response(event, 200, items)
    if path == "/api/allocations" and method == "GET":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        return response(event, 200, scan_prefix("ALC#"))
    if path == "/api/pickups" and method == "GET":
        err = require_role(event, actor, {"admin", "volunteer"})
        if err:
            return err
        items = scan_prefix("TASK#")
        if actor["role"] == "volunteer":
            items = [i for i in items if i.get("status") == "open" or i.get("claimedById") == actor["sub"]]
        for task in items:
            if task.get("claimedById") == actor["sub"] and task.get("shelterRequestId"):
                request = get_item("REQ#" + task["shelterRequestId"])
                if request and request.get("location"):
                    task["notes"] = task.get("notes", "") + " Deliver to " + request["location"] + "."
        return response(event, 200, items)
    if path == "/api/donations" and method == "GET":
        err = require_role(event, actor, {"admin", "donor"})
        if err:
            return err
        items = scan_prefix("DON#")
        if actor["role"] == "donor":
            items = [i for i in items if i.get("donorSub") == actor["sub"]]
        return response(event, 200, items)
    if path == "/api/reconciliations" and method == "GET":
        err = require_role(event, actor, {"admin", "shelter"})
        if err:
            return err
        items = scan_prefix("REC#")
        if actor["role"] == "shelter":
            owned_req_ids = {r["id"] for r in scan_prefix("REQ#") if r.get("ownerSub") == actor["sub"]}
            items = [i for i in items if i.get("shelterRequestId") in owned_req_ids]
        return response(event, 200, items)
    if path == "/api/volunteers" and method == "GET":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        return response(event, 200, scan_prefix("VOL#"))
    if path == "/api/activity" and method == "GET":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        return response(event, 200, sorted(scan_prefix("ACT#"), key=lambda x: x.get("timestamp", ""), reverse=True))

    if path.startswith("/api/allocations/recommendations/") and method == "GET":
        err = require_role(event, actor, {"admin", "shelter"})
        if err:
            return err
        req_id = path.split("/")[-1]
        req_item = get_item(f"REQ#{req_id}")
        if not req_item:
            return response(event, 404, {"error": "Shelter request not found."})
        if actor["role"] == "shelter" and req_item.get("ownerSub") != actor["sub"]:
            return response(event, 403, {"code": "FORBIDDEN_OWNER", "error": "Forbidden: cannot view another shelter's recommendations."})
        cps = scan_prefix("CP#")
        inv = scan_prefix("INV#")
        groups = []
        for item_type in ("blankets", "jackets"):
            needed = int(req_item.get(f"{item_type}Needed", 0))
            allocated = int(req_item.get(f"{item_type}Allocated", 0))
            gap = max(0, needed - allocated)
            candidates = []
            for cp in cps:
                inv_row = next((i for i in inv if i.get("collectionPointId") == cp["id"] and i.get("itemType") == item_type), {})
                avail = int(inv_row.get("availableQuantity", 0))
                if not gap or not avail or cp.get("status", "active") != "active":
                    continue
                dist = None
                if cp.get("coordinatesProvided") and req_item.get("coordinatesProvided"):
                    dist = round(haversine_km(float(req_item["lat"]), float(req_item["lng"]),
                                              float(cp["lat"]), float(cp["lng"])), 1)
                same_dist = bool(cp.get("district")) and cp.get("district") == req_item.get("district")
                urgent = req_item.get("urgency") in {"critical", "high"}
                coverage = min(1, avail / gap)
                score = round((70 if urgent else 55) * coverage + (10 if same_dist else 0)
                              + (max(0, (20 if urgent else 35) - dist) if dist is not None else 0))
                proximity = f"{dist:.1f} km straight-line" if dist is not None else "Distance unknown"
                candidates.append(
                    {
                        "collectionPointId": cp["id"],
                        "collectionPointName": cp["name"],
                        "district": cp.get("district", ""),
                        "address": cp.get("address", ""),
                        "openHours": cp.get("openHours", ""),
                        "itemType": item_type,
                        "availableQuantity": avail,
                        "reservedQuantity": int(inv_row.get("reservedQuantity", 0)),
                        "distanceKm": dist,
                        "sameDistrict": same_dist,
                        "matchScore": score,
                        "dismissed": req_item.get("dismissedMatches", {}).get(inv_row["id"]) == inv_row.get("version", 0),
                        "recommendedQuantity": min(gap, avail),
                        "matchReason": f"{proximity} · {avail} {item_type} available · covers {min(gap, avail)} of {gap} · {'same district' if same_dist else 'different district'}",
                    }
                )
            candidates.sort(key=lambda c: (-c["matchScore"], c["distanceKm"] if c["distanceKm"] is not None else float("inf")))
            groups.append({"itemType": item_type, "needed": needed, "allocated": allocated, "remainingNeed": gap, "candidates": candidates})
        return response(event, 200, {"shelterRequest": req_item, "recommendations": groups, "note": "Admin approval required before reserving stock."})

    # Mutating endpoints: check user/route-scoped idempotency key after authentication
    idem_key = (
        scoped_idem_key(actor, method, path, get_idempotency_key(event))
        if method in {"POST", "PATCH"}
        else None
    )
    cached = get_cached_idempotency(idem_key)
    if cached:
        return response(event, cached[0], cached[1], {"X-Idempotent-Replay": "true"})

    # POST /api/collection-points (admin only)
    if path == "/api/collection-points" and method == "POST":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        if not body.get("name") or not body.get("address") or not body.get("district"):
            return response(event, 400, {"error": "Name, address, and district are required."})
        cp_id = make_id("cp")
        cp = {
            "PK": f"CP#{cp_id}",
            "SK": "META",
            "id": cp_id,
            "name": str(body["name"]).strip(),
            "address": str(body["address"]).strip(),
            "district": str(body["district"]).strip(),
            "coordinatesProvided": body.get("lat") is not None and body.get("lng") is not None,
            "lat": body.get("lat"),
            "lng": body.get("lng"),
            "contactName": str(body.get("contactName", "Site Coordinator")).strip(),
            "contactPhone": str(body.get("contactPhone", "")).strip(),
            "openHours": str(body.get("openHours", "09:00 – 18:00")).strip(),
            "capacity": max(20, int(body.get("capacity", 150))),
            "status": "active",
            "isDemo": False,
        }
        tx = [{"Put": {"TableName": TABLE_NAME, "Item": to_ddb_item(cp)}}]
        for item_type in ("blankets", "jackets"):
            inv_id = make_id("inv")
            tx.append({"Put": {"TableName": TABLE_NAME, "Item": to_ddb_item({"PK": f"INV#{inv_id}", "SK": "META", "id": inv_id, "collectionPointId": cp_id, "collectionPointName": cp["name"], "itemType": item_type, "totalQuantity": 0, "availableQuantity": 0, "reservedQuantity": 0, "deliveredQuantity": 0, "unit": "units", "lastUpdated": now_iso(), "version": 1, "isDemo": False})}})
        tx.append(activity_put_tx(actor, "Collection point added", "system", "collection_point", cp_id, f"Added depot {cp['name']}."))
        if idem_key:
            tx.append(idem_put_tx(idem_key, 201, cp))
        dynamodb_client.transact_write_items(TransactItems=tx)
        return response(event, 201, cp)

    # POST /api/inventory/adjust (admin only, atomic guard >= 0)
    if path == "/api/inventory/adjust" and method == "POST":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        inv_id = body.get("inventoryId")
        delta = int(body.get("delta", 0))
        if not inv_id or delta == 0:
            return response(event, 400, {"error": "Valid inventoryId and non-zero delta required."})
        row = get_item(f"INV#{inv_id}")
        if not row:
            return response(event, 404, {"error": "Inventory missing."})
        if row["availableQuantity"] + delta < 0:
            return response(event, 409, {"code": "INSUFFICIENT_STOCK", "error": "Insufficient stock."})
        tx = [activity_put_tx(actor, "Inventory adjusted", "inventory", "inventory", inv_id,
                              f"{delta:+d} units. {body.get('reason', '')}")]
        if delta < 0:
            assign_receipts(tx, row, -delta, "adjust")
        result = revise(tx, row, availableQuantity=row["availableQuantity"] + delta,
                        totalQuantity=row["totalQuantity"] + delta, lastUpdated=now_iso())
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    # POST /api/donations (admin|donor, atomic transaction updates inventory)
    if path == "/api/donations" and method == "POST":
        err = require_role(event, actor, {"admin", "donor"})
        if err:
            return err
        qty = int(body.get("quantity", 0))
        cp_id = body.get("collectionPointId")
        item_type = body.get("itemType")
        if not body.get("donorName") or not cp_id or item_type not in VALID_ITEMS or qty <= 0:
            return response(event, 400, {"error": "donorName, collectionPointId, valid itemType, and positive quantity are required."})
        cp = get_item(f"CP#{cp_id}")
        if not cp:
            return response(event, 404, {"error": "Collection point not found."})
        inv_rows = [i for i in scan_prefix("INV#") if i.get("collectionPointId") == cp_id and i.get("itemType") == item_type]
        if len(inv_rows) != 1 or cp.get("status", "active") != "active":
            return response(event, 409, {"error": "Depot unavailable or inventory needs repair."})
        don_id = make_id("don")
        donation = {
            "PK": f"DON#{don_id}", "SK": "META", "id": don_id,
            "donorSub": actor["sub"], "tracked": True, "version": 1,
            "donorName": str(body.get("donorName") or actor["name"]).strip(),
            "donorOrg": str(body.get("donorOrg", "Individual Donor")).strip(),
            "collectionPointId": cp_id, "collectionPointName": cp["name"],
            "itemType": item_type, "quantity": qty,
            "allocatedQuantity": 0, "deliveredQuantity": 0,
            "status": "registered", "notes": str(body.get("notes", "")).strip(),
            "createdAt": now_iso(), "isDemo": False,
        }
        tx = [put(donation), activity_put_tx(actor, "Donation registered", "donation", "donation",
                                              don_id, f"Registered {qty} {item_type} at {cp['name']}.")]
        stock = inv_rows[0]
        revise(tx, stock, availableQuantity=stock["availableQuantity"] + qty,
               totalQuantity=stock["totalQuantity"] + qty, lastUpdated=now_iso())
        if idem_key:
            tx.append(idem_put_tx(idem_key, 201, {"donation": donation}))
        dynamodb_client.transact_write_items(TransactItems=tx)
        return response(event, 201, {"donation": donation})

    # POST /api/shelters (admin|shelter)
    if path == "/api/shelters" and method == "POST":
        err = require_role(event, actor, {"admin", "shelter"})
        if err:
            return err
        bn = max(0, int(body.get("blanketsNeeded", 0)))
        jn = max(0, int(body.get("jacketsNeeded", 0)))
        if not body.get("shelterName") or not body.get("location") or bn + jn <= 0:
            return response(event, 400, {"error": "shelterName, location, and at least one item required."})
        req_id = make_id("req")
        urgency = body.get("urgency", "high")
        if urgency not in VALID_URGENCY:
            urgency = "high"
        item = {
            "PK": f"REQ#{req_id}", "SK": "META", "id": req_id,
            "ownerSub": actor["sub"],
            "shelterName": str(body["shelterName"]).strip(),
            "location": str(body["location"]).strip(),
            "district": str(body.get("district", "Central")).strip(),
            "contactName": str(body.get("contactName") or actor["name"]).strip(),
            "coordinatesProvided": body.get("lat") is not None and body.get("lng") is not None,
            "lat": body.get("lat"), "lng": body.get("lng"),
            "blanketsNeeded": bn, "jacketsNeeded": jn,
            "blanketsAllocated": 0, "jacketsAllocated": 0,
            "blanketsDelivered": 0, "jacketsDelivered": 0,
            "originalBlanketsNeeded": bn, "originalJacketsNeeded": jn,
            "urgency": urgency, "status": "open",
            "notes": str(body.get("notes", "")).strip(),
            "version": 1, "createdAt": now_iso(), "updatedAt": now_iso(), "isDemo": False,
        }
        tx = [
            {"Put": {"TableName": TABLE_NAME, "Item": to_ddb_item(item)}},
            activity_put_tx(actor, "Shelter request created", "request", "shelter_request", req_id, f"{item['shelterName']} requested {bn}B/{jn}J."),
        ]
        if idem_key:
            tx.append(idem_put_tx(idem_key, 201, item))
        dynamodb_client.transact_write_items(TransactItems=tx)
        return response(event, 201, item)

    # PATCH /api/shelters/{id} (admin|shelter, preserves completed deliveries)
    if path.startswith("/api/shelters/") and method == "PATCH":
        err = require_role(event, actor, {"admin", "shelter"})
        if err:
            return err
        req_id = path.split("/")[3]
        item = get_item(f"REQ#{req_id}")
        if not item:
            return response(event, 404, {"error": "Shelter request not found."})
        if actor["role"] == "shelter" and item.get("ownerSub") != actor["sub"]:
            return response(event, 403, {"code": "FORBIDDEN_OWNER", "error": "Forbidden: cannot modify another shelter's request."})
        prev_b, prev_j = int(item["blanketsNeeded"]), int(item["jacketsNeeded"])
        next_b = max(0, int(body.get("blanketsNeeded", prev_b)))
        next_j = max(0, int(body.get("jacketsNeeded", prev_j)))
        recs = []
        tx = []
        active = [t for t in scan_prefix("TASK#") if t.get("shelterRequestId") == req_id
                  and t.get("status") in {"open", "claimed", "collected"}]
        for item_type, prev_n, next_n in (("blankets", prev_b, next_b), ("jackets", prev_j, next_j)):
            alloc = int(item.get(f"{item_type}Allocated", 0))
            deliv = int(item.get(f"{item_type}Delivered", 0))
            if alloc > max(next_n, deliv) and next_n != prev_n:
                rec_id = make_id("rec")
                rec = {
                    "PK": f"REC#{rec_id}", "SK": "META", "id": rec_id,
                    "shelterRequestId": req_id, "shelterName": item["shelterName"],
                    "itemType": item_type, "originalRequirement": prev_n,
                    "updatedRequirement": next_n, "existingAllocation": alloc,
                    "completedQuantity": deliv, "remainingNeeded": max(0, next_n - deliv),
                    "excessAllocation": alloc - next_n,
                    "uncommittedExcess": max(0, alloc - max(next_n, deliv + sum(
                        t["quantity"] for t in active if t["itemType"] == item_type and t["status"] == "collected"))),
                    "affectedTaskIds": [t["id"] for t in active if t["itemType"] == item_type],
                    "status": "pending", "resolutionNotes": "",
                    "resolvedAt": None, "resolvedBy": None,
                    "createdAt": now_iso(), "isDemo": False,
                }
                for task in active:
                    if task["itemType"] == item_type and task.get("claimedById"):
                        tx.append(alert(task, f"Demand changed for {task['id']}. Contact dispatch before proceeding."))
                recs.append(rec)
                tx.append({"Put": {"TableName": TABLE_NAME, "Item": to_ddb_item(rec)}})
        for prior in scan_prefix("REC#"):
            if prior.get("shelterRequestId") == req_id and prior["status"] == "pending":
                field = prior["itemType"] + "Needed"
                if body.get(field, item[field]) != item[field]:
                    revise(tx, prior, status="resolved", resolvedAt=now_iso(), resolvedBy=actor["name"],
                           resolutionNotes="Superseded by new requirement")
        if body.get("expectedVersion", item.get("version")) != item.get("version"):
            return response(event, 409, {"error": "Request changed. Refresh first."})
        updated = revise(tx, item, blanketsNeeded=next_b, jacketsNeeded=next_j,
                         urgency=body.get("urgency", item.get("urgency", "high")),
                         notes=body.get("notes", item.get("notes", "")))
        tx.append(activity_put_tx(actor, "Shelter request updated", "request", "shelter_request", req_id,
                                  f"Updated {item['shelterName']} B:{prev_b}->{next_b}, J:{prev_j}->{next_j}."))
        result = {"shelterRequest": updated, "reconciliations": recs}
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    if path == "/api/allocations/review" and method == "POST":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        req_id = body.get("shelterRequestId")
        kind = body.get("itemType")
        dismiss = body.get("dismiss")
        if kind not in VALID_ITEMS or type(dismiss) is not bool:
            return response(event, 400, {"error": "Invalid decision."})
        req = get_item(f"REQ#{req_id}")
        rows = [r for r in scan_prefix("INV#") if r.get("collectionPointId") == body.get("collectionPointId")
                and r.get("itemType") == kind]
        if not req or len(rows) != 1:
            return response(event, 404, {"error": "Request or stock record missing."})
        stock = rows[0]
        if (req.get("version") != body.get("expectedVersion") or
                stock["availableQuantity"] <= 0 or req[kind + "Needed"] <= req[kind + "Allocated"]):
            return response(event, 409, {"error": "Recommendation changed. Refresh first."})
        decisions = dict(req.get("dismissedMatches", {}))
        if dismiss:
            decisions[stock["id"]] = stock["version"]
        else:
            decisions.pop(stock["id"], None)
        action = "Recommendation rejected" if dismiss else "Recommendation restored"
        tx = [activity_put_tx(actor, action, "allocation", "shelter_request", req_id,
                              f"{req['shelterName']} / {kind} / {stock['collectionPointName']}")]
        revise(tx, req, dismissedMatches=decisions)
        result = {"dismissed": dismiss}
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    # POST /api/allocations/approve (admin only, atomic DynamoDB transaction)
    if path == "/api/allocations/approve" and method == "POST":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        req_id = body.get("shelterRequestId")
        cp_id = body.get("collectionPointId")
        item_type = body.get("itemType")
        qty = int(body.get("quantity", 0))
        if not req_id or not cp_id or item_type not in VALID_ITEMS or qty <= 0:
            return response(event, 400, {"error": "Missing or invalid allocation details."})
        req_item = get_item(f"REQ#{req_id}")
        cp = get_item(f"CP#{cp_id}")
        inv_matches = [i for i in scan_prefix("INV#") if i.get("collectionPointId") == cp_id and i.get("itemType") == item_type]
        if not req_item or not cp or not inv_matches:
            return response(event, 404, {"error": "Request, collection point, or inventory record not found."})
        if len(inv_matches) != 1 or cp.get("status", "active") != "active":
            return response(event, 409, {"error": "Check depot and inventory."})
        if qty > req_item.get(item_type + "Needed", 0) - req_item.get(item_type + "Allocated", 0):
            return response(event, 409, {"error": "Quantity exceeds outstanding demand."})
        inv = inv_matches[0]
        if req_item.get("dismissedMatches", {}).get(inv["id"]) == inv.get("version", 0):
            return response(event, 409, {"error": "Restore the rejected recommendation before approval."})
        alc_id, task_id = make_id("alc"), make_id("tsk")
        alc = {"PK": f"ALC#{alc_id}", "SK": "META", "id": alc_id, "shelterRequestId": req_id, "shelterName": req_item["shelterName"], "collectionPointId": cp_id, "collectionPointName": cp["name"], "itemType": item_type, "quantity": qty, "status": "approved", "distanceKm": body.get("distanceKm") if cp.get("coordinatesProvided") and req_item.get("coordinatesProvided") else None, "matchScore": body.get("matchScore"), "matchReason": str(body.get("matchReason", "Admin-approved match")), "approvedBy": actor["name"], "approvedAt": now_iso(), "createdAt": now_iso(), "isDemo": False}
        task = {"PK": f"TASK#{task_id}", "SK": "META", "id": task_id, "allocationId": alc_id, "collectionPointId": cp_id, "collectionPointName": cp["name"], "shelterRequestId": req_id, "shelterName": req_item["shelterName"], "itemType": item_type, "quantity": qty, "deliveredQuantity": 0, "status": "open", "claimedById": None, "claimedByName": None, "claimedAt": None, "collectedAt": None, "deliveredAt": None, "scheduledWindow": "Ready for volunteer pickup", "notes": f"Pick up from {cp['address']}.", "version": 1, "createdAt": now_iso(), "isDemo": False}
        field = f"{item_type}Allocated"
        if inv["availableQuantity"] < qty:
            return response(event, 409, {"code": "INSUFFICIENT_STOCK", "error": "Insufficient available stock."})
        tx = []
        alc["receiptUnits"] = assign_receipts(tx, inv, qty, "reserve")
        tx += [put(alc), put(task), activity_put_tx(actor, "Inventory reserved", "allocation", "allocation",
                                                  alc_id, f"Approved {qty} {item_type} for {req_item['shelterName']}.")]
        updated = revise(tx, req_item, **{field: req_item.get(field, 0) + qty})
        stock = revise(tx, inv, availableQuantity=inv["availableQuantity"] - qty,
                       reservedQuantity=inv["reservedQuantity"] + qty, lastUpdated=now_iso())
        result = {"allocation": alc, "task": task, "inventory": stock, "shelterRequest": updated}
        commit(tx, idem_key, 201, result)
        return response(event, 201, result)

    # POST /api/allocations/{id}/reject (admin only)
    if path.startswith("/api/allocations/") and path.endswith("/reject") and method == "POST":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        alc_id = path.split("/")[3]
        proposal = get_item("ALC#" + alc_id)
        if not proposal or proposal["status"] != "proposed":
            return response(event, 409, {"error": "Only proposed allocations can be dismissed."})
        tx = [activity_put_tx(actor, "Proposal rejected", "allocation", "allocation", alc_id,
                              "Rejected without reserving inventory.")]
        result = revise(tx, proposal, status="released")
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    # POST /api/pickups/{id}/claim (admin|volunteer, conditional write lock, no impersonation)
    if path.startswith("/api/pickups/") and path.endswith("/claim") and method == "POST":
        err = require_role(event, actor, {"admin", "volunteer"})
        if err:
            return err
        task_id = path.split("/")[3]
        requested_vol_id = body.get("volunteerId")
        if actor["role"] == "volunteer" and requested_vol_id and str(requested_vol_id) != actor["sub"]:
            return response(
                event,
                403,
                {"code": "IMPERSONATION_DENIED", "error": "Forbidden: volunteers cannot claim a task as another volunteer."},
            )
        vol_id = actor["sub"] if actor["role"] == "volunteer" else str(requested_vol_id or actor["sub"])
        task = get_item(f"TASK#{task_id}")
        if not task:
            return response(event, 404, {"error": "Pickup not found."})
        if task["status"] != "open" or body.get("expectedVersion", task["version"]) != task["version"]:
            return response(event, 409, {"code": "TASK_ALREADY_CLAIMED", "error": "Pickup claimed or changed. Refresh tasks."})
        tx = [activity_put_tx(actor, "Pickup claimed", "pickup", "pickup_task", task_id, "Pickup assigned.")]
        result = revise(tx, task, status="claimed", claimedById=vol_id, claimedByRole=actor["role"], claimedByName=actor["name"], claimedAt=now_iso())
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    # POST /api/pickups/{id}/collect (admin|volunteer owner)
    if path.startswith("/api/pickups/") and path.endswith("/collect") and method == "POST":
        err = require_role(event, actor, {"admin", "volunteer"})
        if err:
            return err
        task_id = path.split("/")[3]
        existing = get_item(f"TASK#{task_id}")
        if not existing:
            return response(event, 404, {"error": "Pickup task not found."})
        if actor["role"] == "volunteer" and existing.get("claimedById") != actor["sub"]:
            return response(event, 403, {"code": "FORBIDDEN_OWNER", "error": "Forbidden: only the claiming volunteer or admin can confirm collection."})
        if existing["status"] != "claimed" or body.get("expectedVersion", existing["version"]) != existing["version"]:
            return response(event, 409, {"error": "Pickup changed or no longer claimed. Refresh and verify quantity."})
        req = get_item("REQ#" + existing["shelterRequestId"])
        alc = get_item("ALC#" + existing["allocationId"])
        if not req or not alc or alc["status"] not in {"approved", "partially_released"} or request_status(req) == "reconciliation_needed":
            return response(event, 409, {"error": "Check allocation and resolve pending excess before loading."})
        tx = [activity_put_tx(actor, "Pickup collected", "pickup", "pickup_task", task_id, "In transit.")]
        revise(tx, req)
        revise(tx, alc, status="in_transit")
        result = revise(tx, existing, status="collected", collectedAt=now_iso(), scheduledWindow="In transit")
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    # POST /api/pickups/{id}/deliver (admin|volunteer owner, atomic transaction & immutable once delivered)
    if path.startswith("/api/pickups/") and path.endswith("/deliver") and method == "POST":
        err = require_role(event, actor, {"admin", "volunteer"})
        if err:
            return err
        task_id = path.split("/")[3]
        task = get_item(f"TASK#{task_id}")
        if not task:
            return response(event, 404, {"error": "Pickup task not found."})
        if actor["role"] == "volunteer" and task.get("claimedById") != actor["sub"]:
            return response(event, 403, {"code": "FORBIDDEN_OWNER", "error": "Forbidden: only the claiming volunteer or admin can confirm delivery."})
        if task.get("status") == "delivered":
            return response(event, 409, {"code": "ALREADY_DELIVERED", "error": "Completed deliveries cannot be modified or reversed."})
        if task["status"] != "collected":
            return response(event, 409, {"error": "Confirm collection before delivery."})
        qty = task["quantity"]
        kind = task["itemType"]
        req = get_item("REQ#" + task["shelterRequestId"])
        alc = get_item("ALC#" + task["allocationId"])
        rows = [i for i in scan_prefix("INV#") if i.get("collectionPointId") == task["collectionPointId"]
                and i.get("itemType") == kind]
        if (not req or not alc or alc["status"] != "in_transit" or alc["quantity"] != qty or len(rows) != 1
                or min(rows[0]["reservedQuantity"], rows[0]["totalQuantity"]) < qty
                or req[kind + "Delivered"] + qty > req[kind + "Allocated"]):
            return response(event, 409, {"error": "Check allocation, request and reserved inventory."})
        stock = rows[0]
        tx = [activity_put_tx(actor, "Delivery completed", "delivery", "pickup_task", task_id,
                              f"Delivered {qty} {kind} to {task['shelterName']}.")]
        revise(tx, stock, reservedQuantity=stock["reservedQuantity"] - qty,
               totalQuantity=stock["totalQuantity"] - qty, lastUpdated=now_iso(),
               deliveredQuantity=stock.get("deliveredQuantity", 0) + qty)
        delivered = req[kind + "Delivered"] + qty
        revise(tx, req, **{kind + "Delivered": delivered})
        if delivered == req[kind + "Allocated"] and delivered > req[kind + "Needed"]:
            for rec in scan_prefix("REC#"):
                if (rec["status"] == "pending" and rec["shelterRequestId"] == req["id"]
                        and rec["itemType"] == kind):
                    revise(tx, rec, status="resolved", resolvedAt=now_iso(), resolvedBy=actor["name"],
                           resolutionNotes="All assigned units delivered. No depot stock restored.")
        update_receipts(tx, alc.get("receiptUnits", {}), "deliver")
        revise(tx, alc, status="completed")
        result = revise(tx, task, status="delivered", deliveredQuantity=qty,
                        deliveredAt=now_iso(), scheduledWindow="Completed")
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    if path.startswith("/api/reconciliations/") and method == "POST":
        err = require_role(event, actor, {"admin"})
        if err:
            return err
        rec_id, action = path.split("/")[3:5]
        rec = get_item("REC#" + rec_id)
        if not rec or action not in {"release", "reallocate", "notify"}:
            return response(event, 404, {"error": "Reconciliation or operation not found."})
        if rec["status"] != "pending":
            return response(event, 409, {"code": "ALREADY_RESOLVED", "error": "Already resolved."})
        source_id, kind = rec["shelterRequestId"], rec["itemType"]
        source = get_item("REQ#" + source_id)
        if not source:
            return response(event, 404, {"error": "Source request missing."})
        tasks = [get_item("TASK#" + key) for key in rec["affectedTaskIds"]]
        tasks = [t for t in tasks if t and t.get("shelterRequestId") == source_id and t.get("itemType") == kind]
        if action == "notify":
            tx = [alert(t, f"Review pickup {t['id']} with dispatch before proceeding.") for t in tasks
                  if t["status"] in {"claimed", "collected"} and t.get("claimedById")]
            if not tx:
                return response(event, 409, {"error": "No assigned volunteers to notify."})
            result = {"ok": True, "count": len(tx)}
            tx.append(activity_put_tx(actor, "Volunteers notified", "reconciliation", "reconciliation",
                                      rec_id, f"Sent {len(tx)} pickup alerts."))
            commit(tx, idem_key, 200, result)
            return response(event, 200, result)

        field = kind + "Allocated"
        needed = kind + "Needed"
        excess = rec["excessAllocation"]
        if (source[field] != rec["existingAllocation"] or
                ("updatedRequirement" in rec and source.get(needed) != rec["updatedRequirement"])):
            return response(event, 409, {"code": "RECONCILIATION_CONFLICT", "error": "Source allocation changed."})
        qty = min(excess, source[field] - source.get(kind + "Delivered", 0))
        if qty <= 0:
            return response(event, 409, {"code": "NO_UNCOMMITTED_EXCESS", "error": "Completed deliveries are immutable."})
        remaining = qty
        tx, depots, trims = [], {}, {}
        for t in tasks:
            if remaining <= 0 or t["status"] not in {"open", "claimed"}:
                continue
            trim = min(remaining, t["quantity"])
            remaining -= trim
            left = t["quantity"] - trim
            revise(tx, t, quantity=left, status=t["status"] if left else "cancelled")
            if t.get("claimedById"):
                tx.append(alert(t, f"Pickup {t['id']} now has {left} {kind}. Refresh before loading."))
            cp = t.get("collectionPointId")
            depots[cp] = depots.get(cp, 0) + trim
            key = (cp, t.get("allocationId"))
            trims[key] = trims.get(key, 0) + trim
        if remaining or None in depots:
            return response(event, 409, {"code": "INSUFFICIENT_UNCOMMITTED_STOCK",
                                         "error": "Insufficient uncollected stock. Verify physical custody."})
        moved = Counter()
        for (cp, aid), amount in trims.items():
            # Older tasks may lack a link. Only an unambiguous active allocation is safe.
            candidates = [get_item("ALC#" + aid)] if aid else scan_prefix("ALC#")
            matches = [a for a in candidates if a and a["shelterRequestId"] == source_id
                       and a["itemType"] == kind and a["collectionPointId"] == cp
                       and a["status"] in {"approved", "partially_released"}]
            if len(matches) != 1 or matches[0]["quantity"] < amount:
                return response(event, 409, {"error": "Check source allocation links."})
            left = matches[0]["quantity"] - amount
            shares = dict(matches[0].get("receiptUnits", {}))
            for receipt in sorted(list(shares)):
                take = min(amount, shares[receipt])
                if not take:
                    break
                moved[receipt] += take
                shares[receipt] -= take
                amount -= take
                if not shares[receipt]:
                    del shares[receipt]
            revise(tx, matches[0], quantity=left, receiptUnits=shares, status="partially_released" if left else "released")

        revise(tx, source, **{field: source[field] - qty})
        result = {}
        if action == "release":
            update_receipts(tx, moved, "release")
            inventory = scan_prefix("INV#")
            for cp, amount in depots.items():
                matches = [i for i in inventory if i["collectionPointId"] == cp and i["itemType"] == kind]
                if len(matches) != 1 or matches[0]["reservedQuantity"] < amount:
                    return response(event, 409, {"error": "Check reserved inventory."})
                inv = matches[0]
                revise(tx, inv, availableQuantity=inv["availableQuantity"] + amount,
                       reservedQuantity=inv["reservedQuantity"] - amount, lastUpdated=now_iso())
            notes = f"Released {qty} {kind}."
        else:
            target_id = body.get("targetShelterRequestId")
            if target_id == source_id or len(depots) != 1:
                return response(event, 400, {"error": "Choose another shelter. For multiple depots release and approve separately."})
            target = get_item(f"REQ#{target_id}")
            if not target:
                return response(event, 404, {"error": "Target missing."})
            if target.get(needed, 0) - target.get(field, 0) < qty:
                return response(event, 409, {"error": "Target demand too small."})
            if any(t.get("allocationId") for t in tasks):
                rows = [i for i in scan_prefix("INV#") if i.get("collectionPointId") in depots and i.get("itemType") == kind]
                if len(rows) != 1 or rows[0]["reservedQuantity"] < qty:
                    return response(event, 409, {"error": "Check depot reservations."})
                tx.append({"ConditionCheck": {
                    "TableName": TABLE_NAME, "Key": to_ddb_item({"PK": rows[0]["PK"], "SK": "META"}),
                    "ConditionExpression": "reservedQuantity >= :q",
                    "ExpressionAttributeValues": {":q": to_ddb_val(qty)},
                }})
            revise(tx, target, **{field: target.get(field, 0) + qty})
            cp = next(iter(depots))
            cp_name = next(t["collectionPointName"] for t in tasks if t.get("collectionPointId") == cp)
            aid, tid = make_id("alc"), make_id("tsk")
            common = dict(shelterRequestId=target_id, shelterName=target["shelterName"], collectionPointId=cp,
                          collectionPointName=cp_name, itemType=kind, quantity=qty, createdAt=now_iso(), isDemo=False, SK="META")
            notes = f"Reallocated {qty} {kind} to {target['shelterName']}."
            result["allocation"] = dict(common, receiptUnits=dict(moved), PK="ALC#" + aid, id=aid, status="approved",
                                        approvedBy=actor["name"], approvedAt=now_iso(), distanceKm=None,
                                        matchScore=None, matchReason=notes)
            result["task"] = dict(common, PK="TASK#" + tid, id=tid, status="open", version=1,
                                  allocationId=aid, claimedById=None, claimedByName=None, claimedAt=None,
                                  collectedAt=None, deliveredAt=None, deliveredQuantity=0,
                                  scheduledWindow="Ready for volunteer pickup", notes=notes)
            tx.extend([put(result["allocation"]), put(result["task"])])
        result["reconciliation"] = revise(tx, rec, status="resolved", resolvedAt=now_iso(),
                                          resolvedBy=actor["name"], resolutionNotes=notes)
        tx.append(activity_put_tx(actor, "Allocation reconciled", "reconciliation", "reconciliation", rec_id, notes))
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    # Notifications read endpoints — real DynamoDB persistence (no fake success stubs)
    if path == "/api/notifications/read-all" and method == "POST":
        items = sorted(scan_prefix("NTF#"), key=lambda n: n.get("timestamp", ""), reverse=True)
        tx = []
        for n in items:
            if n.get("read"):
                continue
            if not visible(n, actor):
                continue
            revise(tx, n, read=True)
        result = {"ok": True, "updatedCount": len(tx)}
        if tx or idem_key:
            commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    if path.startswith("/api/notifications/") and path.endswith("/read") and method == "POST":
        ntf_id = path.split("/")[3]
        ntf = get_item(f"NTF#{ntf_id}")
        if not ntf:
            return response(event, 404, {"error": "Notification not found."})
        if not visible(ntf, actor):
            return response(event, 403, {"code": "FORBIDDEN_OWNER", "error": "Forbidden: cannot modify another role's notification."})
        tx = []
        result = revise(tx, ntf, read=True)
        commit(tx, idem_key, 200, result)
        return response(event, 200, result)

    # POST /api/demo/reset is strictly disabled in production
    if path == "/api/demo/reset" and method == "POST":
        return response(event, 403, {"error": "Demo reset is disabled in production mode."})

    return response(event, 404, {"error": f"Route not found: {method} {path}"})
