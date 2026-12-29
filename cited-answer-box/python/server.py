import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
from tabstack import APITimeoutError, Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

PORT = int(os.environ.get("PORT", "3006"))
SILENCE_SECONDS = 90  # fail a stream that sends no event for this long
PAGE = Path(__file__).parent / "public" / "index.html"

# On a stream, the read timeout is the longest gap allowed between chunks,
# so it fails a silent stream without capping a long one.
# max_retries=0: a timed-out research call fails instead of being sent again (and billed again).
client = Tabstack(timeout=httpx.Timeout(SILENCE_SECONDS, connect=10), max_retries=0)  # the key stays on the server


def ask(query, send):
    trace_id = None
    stream = client.agent.research(query=query, mode="fast")
    try:
        for event in stream:
            if event.event == "task:trace_context":
                trace_id = event.data.trace_id
            elif event.event == "error":
                raise RuntimeError(f"{event.data.message} (trace {trace_id})")
            elif event.event == "complete":
                data = event.data
                cited = [
                    {"n": i + 1, "url": p.url, "title": p.title or p.url}
                    for i, p in enumerate(data.metadata.cited_pages or [])
                ]
                actions = data.usage.actions if data.usage else None
                return {"report": data.report, "cited": cited, "actions": actions, "traceId": trace_id}
            else:
                send("progress", {"message": event.data.message})
        raise RuntimeError("stream ended without a complete event")
    finally:
        stream.close()  # stops the research request if the browser left


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/":
            body = PAGE.read_bytes()
            self.send_response(200)
            self.send_header("content-type", "text/html; charset=utf-8")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if url.path != "/api/ask":
            self.send_error(404, "not found")
            return
        q = (parse_qs(url.query).get("q") or [""])[0].strip()
        if not q or len(q) > 10_000:
            self.send_error(400, "q must be 1 to 10,000 characters")
            return

        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.send_header("cache-control", "no-cache")
        self.end_headers()

        def send(event, data):
            # A closed browser tab raises BrokenPipeError or ConnectionResetError here, which ends the stream.
            self.wfile.write(f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode())
            self.wfile.flush()

        started = time.monotonic()
        try:
            answer = ask(q, send)
            send("answer", answer)
            ms = round((time.monotonic() - started) * 1000)
            print(f"ok {ms} ms, {len(answer['cited'])} cited, {answer['actions']} action(s), trace {answer['traceId']}", flush=True)
        except (BrokenPipeError, ConnectionResetError):
            print("browser left, research stopped", flush=True)
        except Exception as err:
            timed_out = isinstance(err, (APITimeoutError, httpx.TimeoutException))
            message = f"no event for {SILENCE_SECONDS} s" if timed_out else str(err)
            try:
                send("failed", {"message": message})
            except (BrokenPipeError, ConnectionResetError):
                pass
            print(f"failed: {message}", file=sys.stderr, flush=True)

    def log_message(self, *args):
        pass  # one line per question is printed above instead


print(f"Answer box on http://localhost:{PORT}", flush=True)
ThreadingHTTPServer(("", PORT), Handler).serve_forever()
