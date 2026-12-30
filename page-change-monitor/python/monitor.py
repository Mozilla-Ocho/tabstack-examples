import hashlib
import json
import os
import sys
from urllib.parse import urlsplit

from tabstack import APIError, Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()


def list_schema(description, fields):
    """A schema with one list, `items`, whose entries have these fields (title is required)."""
    return {
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "description": description,
                "items": {"type": "object", "properties": fields, "required": ["title"]},
            }
        },
        "required": ["items"],
    }


LISTING = list_schema(
    "Each entry in the main list, in page order. Skip navigation, ads and footer links.",
    {
        "title": {"type": "string", "description": "Entry title or product name as shown."},
        "url": {"type": ["string", "null"], "description": "Absolute URL the entry links to, or null."},
        "price_usd": {"type": ["number", "null"], "description": "Price in USD if shown, else null."},
    },
)

JOBS = list_schema(
    "Each open job posting listed on the page.",
    {
        "title": {"type": "string", "description": "Job title as shown."},
        "team": {"type": ["string", "null"], "description": "Team or department, or null."},
        "location": {"type": ["string", "null"], "description": "Location as shown, or null."},
        "url": {"type": ["string", "null"], "description": "Absolute URL of the posting, or null."},
    },
)

TARGETS = [
    {"id": "hn-front", "url": "https://news.ycombinator.com/", "schema": LISTING, "key": "url"},
    {"id": "books-control", "url": "https://books.toscrape.com/", "schema": LISTING, "key": "title"},
    {"id": "vercel-careers", "url": "https://vercel.com/careers", "schema": JOBS, "key": "url"},
]

STATE_DIR = "monitor-state"
ALERT_AFTER = 3  # runs in a row without a good read of a page
credits = 0


def host(url):
    return (urlsplit(url).hostname or "").removeprefix("www.")


def load(target_id):
    try:
        with open(f"{STATE_DIR}/{target_id}.json") as f:
            return json.load(f)
    except FileNotFoundError:
        return None  # first run


def diff(before, after, key):
    """Added, removed and changed items between two snapshots, matched on one key field."""
    def key_of(item):
        return str(item.get(key) or item.get("title")).strip().lower()

    old = {key_of(i): i for i in before}
    now = {key_of(i): i for i in after}
    changed = [
        {"key": k, "field": f, "from": old[k].get(f), "to": item.get(f)}
        for k, item in now.items()
        if k in old
        for f in sorted(set(item) | set(old[k]))
        if old[k].get(f) != item.get(f)
    ]
    return {
        "added": [i for k, i in now.items() if k not in old],
        "removed": [i for k, i in old.items() if k not in now],
        "changed": changed,
    }


def check(target):
    global credits
    prev = load(target["id"])

    # 1. Gate: hash the page's markdown. An unchanged page costs one 10-credit read.
    page = client.extract.markdown(url=target["url"], nocache=True)
    credits += 10
    markdown_hash = hashlib.sha256(page.content.encode()).hexdigest()
    if prev and prev["markdown_hash"] == markdown_hash:
        return {"status": "unchanged"}

    # 2. Read the list into the schema, with provenance headers.
    raw = client.extract.with_raw_response.json(
        url=target["url"], json_schema=target["schema"], nocache=True
    )
    credits += 50
    items = raw.parse().get("items") or []
    origin = raw.headers.get("x-tabstack-origin-status")
    final_url = raw.headers.get("x-tabstack-final-url") or target["url"]

    # 3. Guards: a blocked, offsite or empty read never replaces the last good snapshot.
    if origin and not origin.startswith("2"):
        return {"status": f"origin {origin}, snapshot kept", "skipped": True}
    if host(final_url) != host(target["url"]):
        return {"status": f"served from {final_url}, snapshot kept", "skipped": True}
    if not items:
        return {"status": "empty list, snapshot kept", "skipped": True}

    # 4. Store the new snapshot and diff it against the last good one.
    snapshot = {
        "markdown_hash": markdown_hash,
        "items": items,
        "retrieved_at": raw.headers.get("x-tabstack-retrieved-at"),
    }
    with open(f"{STATE_DIR}/{target['id']}.json", "w") as f:
        json.dump(snapshot, f, indent=2)
    if not prev:
        return {"status": f"baseline, {len(items)} items"}
    changes = diff(prev["items"], items, target["key"])
    return {"status": f"{len(prev['items'])} -> {len(items)} items", "url": target["url"], **changes}


def count_miss(misses, target_id, missed):
    """Count runs in a row without a good read, and say so once the snapshot is getting old."""
    misses[target_id] = misses.get(target_id, 0) + 1 if missed else 0
    if misses[target_id] >= ALERT_AFTER:
        print(f"ALERT {target_id}: no good read in {misses[target_id]} runs; its snapshot is getting old", file=sys.stderr)


def main():
    os.makedirs(STATE_DIR, exist_ok=True)
    feed = []
    misses = load("_misses") or {}
    stopped = None
    for target in TARGETS:
        try:
            result = check(target)
        except APIError as error:
            # Out of credits (402) or a refused key (401) fails every later page too: stop, and keep their snapshots.
            if getattr(error, "status_code", None) in (401, 402):
                stopped = f"ALERT run stopped at {target['id']}, the rest was not checked: {error}"
                break
            # Any other failing page should not stop the run.
            print(f"{target['id']:<16} {error}", file=sys.stderr)
            count_miss(misses, target["id"], missed=True)
            continue
        count_miss(misses, target["id"], missed="skipped" in result)
        counts = ""
        if "added" in result:
            counts = f"  +{len(result['added'])} -{len(result['removed'])} ~{len(result['changed'])}"
            if result["added"] or result["removed"] or result["changed"]:
                feed.append({"id": target["id"], **result})
        print(f"{target['id']:<16} {result['status']}{counts}")
    with open(f"{STATE_DIR}/_misses.json", "w") as f:
        json.dump(misses, f, indent=2)
    with open("changes.json", "w") as f:
        json.dump(feed, f, indent=2)
    print(f"\n{len(feed)} pages changed; wrote changes.json ({credits} credits)")
    if stopped:
        sys.exit(stopped)


if __name__ == "__main__":
    main()
