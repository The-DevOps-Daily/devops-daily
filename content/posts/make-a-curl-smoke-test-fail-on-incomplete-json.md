---
title: 'Make a curl smoke test fail on incomplete JSON'
excerpt: 'Use curl and jq to distinguish HTTP errors, interrupted transfers, and invalid JSON responses in a deployment smoke test.'
category:
  name: 'DevOps'
  slug: 'devops'
date: '2026-12-04'
publishedAt: '2026-12-04T08:30:00Z'
updatedAt: '2026-12-04T08:30:00Z'
readingTime: '6 min read'
author:
  name: 'Zhang Bo'
  slug: 'zhang-bo'
tags:
  - DevOps
  - API Testing
  - CLI
  - CI/CD
---

A deployment check that only reads the HTTP status line can pass even if a client never receives a complete response. A JSON media lookup makes the problem concrete. The server might return 200 while a proxy closes the connection midway through the body, or it might deliver a complete document without the asset ID the next step needs.

I maintain the [EasyDown API documentation](https://easydown.org/docs/en/api) for a service that resolves public media URLs. The local fixture below models a smaller response contract so that you can reproduce the failures on a CI runner without credentials, a real lookup, or a metered request. Its field names are specific to the fixture.

## Start with a loopback fixture

Save the following as `fixture.py`. It listens on `127.0.0.1` and serves seven deterministic cases. The `/partial` route declares the size of the complete response, writes only the first 19 bytes, and closes the connection.

```python
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import sys


READY = b'{"state":"ready","result":{"assetId":"fixture-42"}}'


class SmokeFixture(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        responses = {
            "/ready": (200, READY, len(READY)),
            "/partial": (200, READY[:19], len(READY)),
            "/wrong-shape": (200, b'{"state":"ready","result":{"assetId":null}}', None),
            "/extra-object": (200, READY + b"\n" + READY, None),
            "/bad-json": (200, READY[:-1], None),
            "/redirect": (302, READY, None),
            "/unavailable": (503, b'{"state":"unavailable"}', None),
        }
        status, payload, reported_size = responses.get(self.path, (404, b"{}", None))
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(
            len(payload) if reported_size is None else reported_size
        ))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    with ThreadingHTTPServer(("127.0.0.1", port), SmokeFixture) as server:
        print(server.server_address[1], flush=True)
        server.serve_forever()
```

Run `python3 fixture.py 8000` in one terminal. I used Python 3.13.7, curl 8.7.1, and jq 1.7.1. Use another free port if 8000 is already occupied.

## Give the HTTP transfer its own failure path

Save this probe as `check-api.sh`. It writes the response to a temporary file so the script can inspect curl's exit status before passing bytes to jq. Errors and bodies stay separate, which also avoids printing a provider response into CI logs.

```sh
#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  printf 'Usage: sh check-api.sh URL\n' >&2
  exit 2
fi

response_file=$(mktemp)
trap 'rm -f "$response_file"' EXIT

if http_status=$(curl --silent --show-error --fail --max-time 3 \
    --write-out "%{http_code}" --output "$response_file" "$1"); then
  :
else
  status=$?
  printf 'HTTP request failed (curl exit %s)\n' "$status" >&2
  exit "$status"
fi

if [ "$http_status" != 200 ]; then
  printf 'Unexpected HTTP status %s; expected 200\n' "$http_status" >&2
  exit 1
fi

if ! jq --slurp --exit-status '
  length == 1
  and (.[0].state == "ready")
  and (.[0].result.assetId | type == "string" and length > 0)
' "$response_file" >/dev/null; then
  printf 'Response contract failed\n' >&2
  exit 1
fi

printf 'HTTP transfer and response contract passed\n'
```

The three checks answer different questions:

- **Did curl finish the transfer?** An interrupted body returns a curl failure even when the response began with HTTP 200. The script preserves that exit code.
- **Did the server return the expected status?** curl's `--fail` rejects HTTP 400 and higher. Checking the recorded status explicitly also rejects a redirect that happens to include a valid-looking body.
- **Did the response meet the contract?** jq slurps all JSON values into an array so two concatenated objects fail the one-document check. A single object still needs a ready state and a nonempty string asset ID.

If the fixture is running on port 8000, try the valid response and the interrupted response in a second terminal:

```sh
sh check-api.sh http://127.0.0.1:8000/ready
sh check-api.sh http://127.0.0.1:8000/partial
```

The first command printed `HTTP transfer and response contract passed`. The second returned 18 and printed `HTTP request failed (curl exit 18)` after curl reported the incomplete response. I also checked the other routes locally:

| Route | Probe exit | What it catches |
| --- | ---: | --- |
| `/ready` | 0 | HTTP 200 with exactly one complete document and a usable result |
| `/partial` | 18 | Transfer ends before the declared body length |
| `/wrong-shape` | 1 | Complete JSON with a null asset ID |
| `/extra-object` | 1 | Two valid JSON values in one response |
| `/bad-json` | 1 | Complete transfer with malformed JSON |
| `/redirect` | 1 | Unexpected HTTP status despite a valid body |
| `/unavailable` | 22 | HTTP 503 |

## Wire the probe into CI

Start a fixture process from the smoke-test step and wait until its port is listening. Then invoke the probe without suppressing its exit status. For a deployment smoke test, point it at a controlled staging endpoint and replace the sample predicate with that endpoint's public response contract.

Keep the status check and the body check even if an orchestration tool already reports HTTP failures. Separating the transfer result from the contract result gives the on-call engineer a concrete next step. A curl exit 18 points toward the response path. A complete body with a missing ID points toward the API or its adapter.
