"""Local-only interactive fixture for the real Python handler. No AWS access required."""
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock
from pathlib import Path
from urllib.parse import urlsplit

import boto3
from moto import mock_aws

SITE = Path(__file__).resolve().parents[1] / ".rehearsal"
USERS = {"Admin": "Admins", **{f"{role} {letter}": role + "s"
                              for role in ("Donor", "Shelter", "Volunteer") for letter in "AB"}}


class Rehearsal(BaseHTTPRequestHandler):
    def serve(self):
        host = f"127.0.0.1:{self.server.server_port}"
        if self.headers.get("Host") != host or self.headers.get("Origin", "http://" + host) != "http://" + host:
            return self.send_error(403)
        path = urlsplit(self.path).path
        if path.startswith("/api/"):
            role = self.headers.get("Authorization", "").removeprefix("Bearer ")
            if role not in USERS:
                return self.send_error(401)
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 <= size <= 65536:
                return self.send_error(413)
            claims = {"sub": role, "name": role, "token_use": "access", "cognito:groups": [USERS[role]]}
            event = {"requestContext": {"http": {"method": self.command}, "authorizer": {"jwt": {"claims": claims}}},
                     "rawPath": path, "headers": dict(self.headers), "body": self.rfile.read(size).decode()}
            with self.server.lock:
                response = self.server.handler(event, None)
            status, data, mime = response["statusCode"], response["body"].encode(), "application/json"
        else:
            asset = SITE / "index.html"
            if path.startswith("/assets/"):
                asset = SITE / "assets" / Path(path).name
            if not asset.is_file():
                return self.send_error(404)
            mime = {".js": "text/javascript", ".css": "text/css", ".html": "text/html"}.get(asset.suffix)
            if not mime:
                return self.send_error(404)
            status, data = 200, asset.read_bytes()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_PATCH = serve


def main(port=5178):
    os.environ.update(AWS_DEFAULT_REGION="ap-southeast-2", AWS_EC2_METADATA_DISABLED="true",
                      TABLE_NAME="LocalRehearsal")
    with mock_aws(), ThreadingHTTPServer(("127.0.0.1", port), Rehearsal) as server:
        boto3.resource("dynamodb").create_table(
            TableName="LocalRehearsal", BillingMode="PAY_PER_REQUEST",
            KeySchema=[dict(AttributeName="PK", KeyType="HASH"), dict(AttributeName="SK", KeyType="RANGE")],
            AttributeDefinitions=[dict(AttributeName=k, AttributeType="S") for k in ("PK", "SK")])
        from backend.handler import handler
        server.lock = Lock()
        server.handler = handler
        print(f"Local rehearsal at http://127.0.0.1:{server.server_port}/login", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
