import hmac
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from tabstack import Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()
PORT = int(os.environ.get("ADAPTER_PORT", "8788"))
ADAPTER_KEY = os.environ.get("ADAPTER_KEY")  # the key you enter in Open WebUI
if not ADAPTER_KEY:
    # Without a key, anyone who can reach the port could spend your credits.
    sys.exit("Set ADAPTER_KEY to the key you will enter in Open WebUI.")


def search(query, count):
    """External web search: {query, count} -> [{link, title, snippet}].
    Tabstack has no links-only endpoint, so the list comes from /research cited pages."""
    # "with" closes the stream when this returns early; left open, it can hang later calls from other threads.
    with client.agent.research(query=query, mode="fast") as stream:
        for event in stream:
            if event.event == "error":
                raise RuntimeError(f"research failed: {event.data.message}")
            if event.event == "complete":
                report = re.sub(r"\s+", " ", event.data.report)
                # Cited pages can repeat one page under different query strings; keep the first of each.
                seen, pages = set(), []
                for page in event.data.metadata.cited_pages or []:
                    url = urlsplit(page.url)
                    key = f"{url.scheme}://{url.netloc}{url.path}"
                    if key not in seen:
                        seen.add(key)
                        pages.append(page)
                return [
                    {"link": p.url, "title": p.title or p.url, "snippet": report[:500]}
                    for p in pages[:count]
                ]
    return []


def read_page(url):
    try:
        return {"page_content": client.extract.markdown(url=url).content, "metadata": {"source": url}}
    except Exception:
        return None  # failed URLs are skipped


def load(urls):
    """External web loader: {urls} -> [{page_content, metadata}]."""
    with ThreadPoolExecutor(max_workers=8) as pool:
        return [page for page in pool.map(read_page, urls) if page]


class Handler(BaseHTTPRequestHandler):
    def send(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            expected = f"Bearer {ADAPTER_KEY}".encode()
            if not hmac.compare_digest(self.headers.get("Authorization", "").encode(), expected):
                return self.send(401, {"error": "unauthorized"})
            try:
                length = int(self.headers.get("Content-Length") or 0)
                if length < 0:
                    raise ValueError("negative Content-Length")
                body = json.loads(self.rfile.read(length) or b"{}")
            except ValueError:
                return self.send(400, {"error": "request body is not JSON"})
            if not isinstance(body, dict):
                return self.send(400, {"error": "request body is not a JSON object"})
            if self.path == "/search":
                try:
                    count = float(body.get("count"))
                except (TypeError, ValueError, OverflowError):
                    count = 0.0
                n = int(count) if count.is_integer() and count > 0 else 5  # inf, nan and 2.5 fall back to 5
                return self.send(200, search(str(body.get("query") or ""), n))
            if self.path == "/load":
                urls = body.get("urls")
                return self.send(200, load([str(u) for u in urls] if isinstance(urls, list) else []))
            self.send(404, {"error": "POST /search or /load"})
        except Exception as error:
            self.send(502, {"error": str(error)})

    def log_message(self, *args):
        pass  # keep the console quiet


print(f"Open WebUI adapter listening on port {PORT}", file=sys.stderr)
ThreadingHTTPServer(("", PORT), Handler).serve_forever()
