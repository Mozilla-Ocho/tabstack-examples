import asyncio
import hashlib
import os
import re
import sys
from urllib.parse import urlparse

import httpx
from tabstack import AsyncTabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = AsyncTabstack()
ENTITY = "Wells Fargo & Company (NYSE: WFC), the US bank holding company, and its subsidiary Wells Fargo Bank, N.A."
FILING_URL = "https://files.consumerfinance.gov/f/documents/cfpb_wells-fargo-na-2022_consent-order_2022-12.pdf"


def is_official(url):
    return re.search(r"\.(gov|mil)$|(^|\.)(finra\.org|fca\.org\.uk)$", urlparse(url).hostname or "") is not None


FILING_SCHEMA = {
    "type": "object",
    "properties": {
        "respondent": {"type": "string", "description": "The legal name of the respondent the order is issued against"},
        "issuing_agency": {"type": "string"},
        "proceeding_number": {"type": "string", "description": "The File No. or docket number on the first page"},
        "order_date": {"type": "string", "description": "The date the order was issued, as written"},
        "civil_money_penalty_usd": {"type": "number", "description": "The civil money penalty in US dollars, as a plain number"},
    },
    "required": ["respondent", "issuing_agency", "civil_money_penalty_usd"],
}


# 1. Adverse media screen: a cited report. nocache keeps every read fresh and out of the shared cache.
async def screen():
    query = (
        f"Adverse media and regulatory screening for {ENTITY} List enforcement actions, consent orders, "
        "civil money penalties and major litigation since 2016, each with date, regulator or court, amount and status. "
        "Prefer primary sources from regulators and courts. Exclude unrelated entities with similar names."
    )
    async for event in await client.agent.research(query=query, mode="fast", nocache=True):
        if event.event == "error":
            raise RuntimeError(f"research failed: {event.data.message}")
        if event.event == "complete":
            return event.data
    raise RuntimeError("research stream ended without a complete event")


async def download(url):
    async with httpx.AsyncClient(follow_redirects=True, timeout=60) as http:
        res = await http.get(url)
        if not res.is_success:
            raise RuntimeError(f"our download failed: {res.status_code}")
        return res.content


# 2. A primary document by URL: fields with extract.json, the text with extract.markdown, and our own download.
async def read_document(url):
    raw, text, body = await asyncio.gather(
        client.extract.with_raw_response.json(url=url, json_schema=FILING_SCHEMA, nocache=True),
        client.extract.markdown(url=url, nocache=True),
        download(url),
    )
    return {
        "data": await raw.parse(),
        "text": re.sub(r"[,$]", "", text.content or ""),
        "checksum": raw.headers.get("x-tabstack-checksum"),
        "cache": raw.headers.get("x-tabstack-cache"),
        "origin_status": raw.headers.get("x-tabstack-origin-status"),
        "ours": "sha256:" + hashlib.sha256(body).hexdigest(),
    }


async def main():
    result, filing = await asyncio.gather(screen(), read_document(FILING_URL))
    report = result.report
    cited = result.metadata.cited_pages or []

    print(f"Findings ({len(cited)} cited pages, {sum(is_official(p.url) for p in cited)} on official domains):")
    print(report[:600] + (" ..." if len(report) > 600 else ""))
    for i, p in enumerate(cited):
        print(f"  [{i + 1}] {'official ' if is_official(p.url) else '         '}{p.url}")
    unresolved = [m for m in re.findall(r"\[([^\[\]]+)\](?!\()", report)
                  if not (m.isdigit() and 1 <= int(m) <= len(cited))]
    if unresolved:
        print(f"  unsourced markers: {', '.join(unresolved)}")

    f = filing["data"]
    penalty = f.get("civil_money_penalty_usd")
    # The penalty as a whole number, so 1700000000.0 is looked up as "1700000000".
    penalty_text = str(int(penalty)) if isinstance(penalty, (int, float)) and penalty == int(penalty) else str(penalty)
    print("\nFiling:")
    print(f"  {f.get('respondent')} | {f.get('issuing_agency')} | {f.get('proceeding_number')} | {f.get('order_date')}")
    shown = f"${penalty:,.0f}" if isinstance(penalty, (int, float)) else str(penalty)
    print(f"  penalty {shown} (in the PDF text: {'yes' if penalty is not None and penalty_text in filing['text'] else 'no'})")
    print(f"  origin status {filing['origin_status']}, cache {filing['cache']}")
    print(f"  checksum {'matches' if filing['checksum'] == filing['ours'] else 'differs from'} our download ({filing['ours'][:23]}...)")
    # Credits: 250 per fast research action, 50 per extract.json call, 10 per extract.markdown call.
    actions = (result.usage.actions if result.usage else None) or 1
    print(f"\ncredits: {250 * actions + 50 + 10}")


try:
    asyncio.run(main())
except Exception as err:
    sys.exit(str(err))
