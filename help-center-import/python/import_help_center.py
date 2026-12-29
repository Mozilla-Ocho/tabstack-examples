import json
import os
import re
import sys
from urllib.parse import urlsplit

from tabstack import APIError, Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()

INDEX_URL = "https://support.signal.org/hc/en-us"
PDF_URL = "https://signal.org/docs/specifications/x3dh/x3dh.pdf"
ARTICLE_LIMIT = 10
CHUNK_MAX_CHARS = 1800

calls = 0


def read(url, content):
    """One markdown extract call that keeps the provenance headers."""
    global calls
    raw = client.extract.with_raw_response.markdown(url=url, content=content, metadata=True, nocache=True)
    calls += 1
    data = raw.parse()
    title = (data.metadata.title if data.metadata else None) or url
    return {
        "markdown": data.content,
        "title": title,
        "retrieved_at": raw.headers.get("x-tabstack-retrieved-at"),
        "checksum": raw.headers.get("x-tabstack-checksum"),
    }


def links(markdown, base):
    """Links in markdown read with content "full", limited to this help center, as https without anchors."""
    found = []
    for href in re.findall(r"\]\((https?://[^)\s]+)", markdown):
        try:
            url = urlsplit(href)
        except ValueError:
            continue  # a malformed link is skipped
        if url.netloc != base.netloc or not url.path.startswith(base.path):
            continue
        clean = f"https://{url.netloc}{url.path}"
        if clean not in found:
            found.append(clean)
    return found


def discover():
    """The index lists categories, and each category page lists its articles."""
    base = urlsplit(INDEX_URL)
    index = read(INDEX_URL, "full")
    categories = [u for u in links(index["markdown"], base) if "/categories/" in u]
    articles = {}  # article id -> URL
    for category in categories:
        try:
            page = read(category, "full")
        except APIError as error:
            print(f"skipped {category}: {error}", file=sys.stderr)
            continue
        for url in links(page["markdown"], base):
            match = re.search(r"/articles/(\d+)", url)
            if match and match.group(1) not in articles:
                articles[match.group(1)] = url
    print(f"discovered {len(articles)} articles in {len(categories)} categories")
    return list(articles.values())


def chunk(markdown, source):
    """Split on headings and bold-only lines, start a new chunk at a paragraph past the cap, keep the PDF page."""
    chunks, path, lines, page = [], [], [], None

    def flush():
        paragraphs = [p for p in re.split(r"\n{2,}", "\n".join(lines).strip()) if p]
        lines.clear()
        text = ""
        for paragraph in paragraphs:
            if text and len(text) + len(paragraph) > CHUNK_MAX_CHARS:
                chunks.append({**source, "heading_path": [h[1] for h in path], "page": page, "text": text})
                text = ""
            text = f"{text}\n\n{paragraph}" if text else paragraph
        if text:
            chunks.append({**source, "heading_path": [h[1] for h in path], "page": page, "text": text})

    for line in markdown.split("\n"):
        marker = re.match(r"^<!--\s*PAGE\s+(\d+)\s*-->", line)
        if marker:
            flush()
            page = int(marker.group(1))
            continue
        atx = re.match(r"^(#{1,6})\s+(.*)$", line)
        bold = re.match(r"^\*\*([^*].*?)\*\*$", line.strip())
        if atx or bold:
            flush()
            level = len(atx.group(1)) if atx else 4
            while path and path[-1][0] >= level:
                path.pop()
            path.append((level, (atx.group(2) if atx else bold.group(1)).replace("**", "").strip()))
            continue
        lines.append(line)
    flush()
    return chunks


def main():
    articles = discover()[:ARTICLE_LIMIT]
    chunks = []
    for url in articles + [PDF_URL]:
        try:
            page = read(url, "main")
        except APIError as error:
            # One unreadable page should not stop the import.
            print(f"skipped {url}: {error}", file=sys.stderr)
            continue
        source = {
            "source_url": url,
            "title": page["title"],
            "retrieved_at": page["retrieved_at"],
            "checksum": page["checksum"],
        }
        page_chunks = chunk(page["markdown"], source)
        chunks.extend(page_chunks)
        print(f"{len(page_chunks):>3} chunks  {page['title']}")
    with open("chunks.jsonl", "w") as out:
        out.writelines(json.dumps(c) + "\n" for c in chunks)
    print(f"wrote {len(chunks)} chunks to chunks.jsonl from {calls} calls ({calls * 10} credits)")


if __name__ == "__main__":
    try:
        main()
    except APIError as error:
        sys.exit(f"Tabstack error: {error}")
