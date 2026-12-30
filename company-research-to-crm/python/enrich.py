import asyncio
import json
import os
import re
import sys
from datetime import datetime, timezone
from urllib.parse import urlsplit

from tabstack import AsyncTabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = AsyncTabstack()
DOMAIN = sys.argv[1] if len(sys.argv) > 1 else "mozilla.ai"

# Write nested types inline: extract.json does not follow $ref or $defs (a $ref list comes back as strings).
HOMEPAGE_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string", "description": "Commonly used company name"},
        "description": {"type": "string", "description": "One sentence on what the company sells, from the hero text"},
        "industry": {"type": "string", "description": "Primary industry in 1 to 4 words"},
        "products": {"type": "array", "items": {"type": "string"}, "description": "Product names listed on the page. Max 8."},
        "github_org": {"type": "string", "description": "GitHub organization linked from the page, if present"},
    },
}

# research has no output schema, so ask for labeled lines and parse them.
QUERY = f"""Research the company whose website is {DOMAIN} (only this company). Answer with exactly these labeled lines, each followed by its citation markers, and write "unknown" when no source states it:
Ownership: <private | public (exchange: ticker) | acquired (by whom, date)>
Employees: <number or range>
Total funding: <amount in USD>
News 1: <date YYYY-MM-DD> | <headline>
News 2: <date YYYY-MM-DD> | <headline>
News items must be about this company and from the last 6 months."""


async def research():
    async for event in await client.agent.research(query=QUERY, mode="fast"):
        if event.event == "error":
            raise RuntimeError(f"research failed: {event.data.message}")
        if event.event == "complete":
            return event.data
    raise RuntimeError("research stream ended without a complete event")


async def main():
    homepage, result = await asyncio.gather(
        client.extract.with_raw_response.json(url=f"https://{DOMAIN}", json_schema=HOMEPAGE_SCHEMA),
        research(),
    )
    record = {
        "domain": DOMAIN,
        "enriched_at": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "facts": {},
        "dropped_unsourced": [],
    }

    # Homepage facts: the source is the URL Tabstack read, after redirects.
    page_url = homepage.headers.get("x-tabstack-final-url")
    host = lambda url: (urlsplit(url).hostname or "").removeprefix("www.")
    if page_url and host(page_url) != host(f"https://{DOMAIN}"):
        print(f"Check the owner: {DOMAIN} now leads to {page_url}", file=sys.stderr)
    for key, value in (await homepage.parse()).items():
        if value is None or value == "" or value == []:
            continue
        if page_url:
            record["facts"][key] = {"value": value, "sources": [page_url], "method": "extract.json"}
        else:
            record["dropped_unsourced"].append(key)

    # Research facts: each line's [n] markers resolve to cited_pages[n - 1]. A line with no resolvable marker is dropped.
    cited = result.metadata.cited_pages or []
    for raw in result.report.split("\n"):
        line = re.sub(r"^[-*]\s+", "", raw.replace("**", "")).strip()
        match = re.match(r"^(Ownership|Employees|Total funding|News \d):\s*(.*)$", line, re.I)
        if not match:
            continue
        key = re.sub(r"\s+", "_", match.group(1).lower())
        value = re.sub(r"\[[^\]]+\]", "", match.group(2)).strip()
        if not value or re.match(r"unknown\b", value, re.I):
            continue
        sources = []
        for n in re.findall(r"\[(\d+)\]", match.group(2)):
            if 1 <= int(n) <= len(cited) and cited[int(n) - 1].url not in sources:
                sources.append(cited[int(n) - 1].url)
        if sources:
            record["facts"][key] = {"value": value, "sources": sources, "method": "research"}
        else:
            record["dropped_unsourced"].append(key)

    print(json.dumps(record, indent=2, ensure_ascii=False))
    # Credits: 50 for extract.json, 250 per fast research action.
    actions = (result.usage.actions if result.usage else None) or 1
    print(f"facts: {len(record['facts'])}, dropped: {len(record['dropped_unsourced'])}, credits: {50 + 250 * actions}")


try:
    asyncio.run(main())
except Exception as err:
    sys.exit(str(err))
