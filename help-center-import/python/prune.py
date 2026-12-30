import json
import os
import sys
from pathlib import Path

from tabstack import APIError, APIStatusError, Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()


def is_gone(url: str) -> bool:
    """True only when the site itself says the page is gone. Anything else keeps the chunks."""
    try:
        # effort "max" loads the page in a browser, and its origin status is the site's own answer.
        response = client.extract.with_raw_response.markdown(url=url, effort="max", nocache=True)
        return response.headers.get("x-tabstack-origin-status") in ("404", "410")
    except APIError as error:
        if isinstance(error, APIStatusError) and error.status_code in (401, 402):
            raise  # a key or credit problem, not the page
        if "url not found" in str(error):
            return True
        print(f"kept {url}: {error}", file=sys.stderr)
        return False


def main() -> None:
    path = Path("chunks.jsonl")
    if not path.exists():
        sys.exit("No chunks.jsonl here. Run the import first.")
    stored = [json.loads(line) for line in path.read_text(encoding="utf-8").split("\n") if line]
    # Pass the URLs discovery no longer finds, or nothing to check every stored page.
    stored_urls = list(dict.fromkeys(chunk["source_url"] for chunk in stored))
    args = list(dict.fromkeys(sys.argv[1:]))
    for url in args:
        if url not in stored_urls:
            print(f"not in chunks.jsonl, skipped: {url}", file=sys.stderr)
    urls = [url for url in args if url in stored_urls] if args else stored_urls

    gone = [url for url in urls if is_gone(url)]

    kept = [chunk for chunk in stored if chunk["source_url"] not in gone]
    path.write_text("".join(json.dumps(chunk, ensure_ascii=False) + "\n" for chunk in kept), encoding="utf-8")
    for url in gone:
        print(f"gone {url}")
    print(f"checked {len(urls)} pages, deleted {len(stored) - len(kept)} chunks, kept {len(kept)}")


if __name__ == "__main__":
    try:
        main()
    except APIError as error:
        sys.exit(f"Tabstack error: {error}")
