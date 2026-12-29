import asyncio
import os
import re
import sys
from urllib.parse import urljoin, urlparse

from tabstack import AsyncTabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = AsyncTabstack()
QUESTION = (
    "Prepare a meeting-prep brief on the surgical robotics market and Intuitive Surgical (NASDAQ: ISRG). "
    "Cover market size estimates with year, value, CAGR and publisher; the main competitors; and Intuitive Surgical's "
    "most recently reported quarter: revenue, GAAP net income and worldwide procedure growth. Cite a source for every figure."
)
IR_HOME = "https://isrg.intuitive.com/"
MAX_PAGES = 6  # cited pages to read for market figures

MARKET_SCHEMA = {
    "type": "object",
    "properties": {
        "market_size_estimates": {
            "type": "array",
            "description": "Every market size figure the page states for surgical robotics. Empty if none.",
            "items": {
                "type": "object",
                "properties": {
                    "value": {"type": "number", "description": "The number as stated, without the unit"},
                    "unit": {"type": "string", "description": 'For example "USD billion"'},
                    "year": {"type": "integer"},
                    "publisher": {"type": "string", "description": "The firm that published the estimate"},
                },
            },
        },
    },
}
RELEASES_SCHEMA = {
    "type": "object",
    "properties": {
        "releases": {
            "type": "array",
            "items": {"type": "object", "properties": {"title": {"type": "string"}, "url": {"type": "string", "description": "Absolute link to the release"}}},
        },
    },
}
FINANCIALS_SCHEMA = {
    "type": "object",
    "properties": {
        "period_label": {"type": "string", "description": 'The fiscal period reported, for example "Q3 2026"'},
        "revenue_usd_millions": {"type": "number", "description": "Total worldwide revenue for the quarter, in USD millions"},
        "gaap_net_income_usd_millions": {"type": "number"},
        "worldwide_procedure_growth_pct": {"type": "number"},
    },
}

credits = {"research": 0, "extract_json": 0, "extract_markdown": 0}


# A slow page can hold a run for minutes: cap each extract.json call at 90 s and count credits for calls that return.
async def extract_json(url, json_schema):
    data = await client.with_options(timeout=90, max_retries=0).extract.json(url=url, json_schema=json_schema, nocache=True)
    credits["extract_json"] += 50
    return data


async def research(query):
    async for event in await client.agent.research(query=query, mode="fast", nocache=True):
        if event.event == "error":
            raise RuntimeError(f"research failed: {event.data.message}")
        if event.event == "complete":
            return event.data
    raise RuntimeError("research stream ended without a complete event")


async def market_figures(url):
    try:
        data = await extract_json(url, MARKET_SCHEMA)
    except Exception:
        return None  # read failed or hit the 90 s cap
    values = []
    for x in data.get("market_size_estimates") or []:
        if isinstance(x.get("value"), (int, float)):
            values.append(x["value"] / 1000 if re.search("million", x.get("unit") or "", re.I) else x["value"])
    return values


def host_path(u):
    x = urlparse(urljoin(IR_HOME, u))
    return x.netloc + x.path


async def main():
    # 1. One cited answer.
    result = await research(QUESTION)
    report = result.report
    cited = result.metadata.cited_pages or []
    credits["research"] = 250 * ((result.usage.actions if result.usage else None) or 1)
    print(f"research: {len(cited)} cited pages, {len(report.split())} words")

    # 2. Market figures as numbers from the cited pages, then each "$N billion [n]" in the report against page n.
    pages = cited[:MAX_PAGES]
    figures = await asyncio.gather(*(market_figures(p.url) for p in pages))
    print(f"market pages read: {sum(f is not None for f in figures)} of {len(pages)}")
    for sentence in re.split(r"\n+|(?<=[.;])\s+(?=[A-Z*])", report):
        marks = list(dict.fromkeys(int(m) for m in re.findall(r"\[(\d+)\]", sentence)))
        for value in re.findall(r"\$?\s?(\d+(?:\.\d+)?)\s*(?:billion|bn)", sentence, re.I):
            status = []
            for n in marks:
                if not 1 <= n <= len(figures):
                    status.append(f"[{n}] not read")
                elif figures[n - 1] is None:
                    status.append(f"[{n}] read failed")
                elif any(abs(v - float(value)) < 0.006 for v in figures[n - 1]):
                    status.append(f"[{n}] on page")
                else:
                    status.append(f"[{n}] not on page")
            print(f"  ${value} billion: {', '.join(status) or 'no marker'}")

    # 3. The latest earnings release from the company's own site. extract.json can return a relative link, or a
    #    link that is not on the page, so resolve it and use it only if the page's markdown links the same path.
    listing, page = await asyncio.gather(
        extract_json(IR_HOME, RELEASES_SCHEMA),
        client.extract.markdown(url=IR_HOME, content="full", nocache=True),
    )
    credits["extract_markdown"] += 10
    linked = {host_path(u) for u in re.findall(r"\]\(([^)\s]+)\)", page.content or "")}
    candidates = [
        {**r, "url": urljoin(IR_HOME, r["url"])}
        for r in listing.get("releases") or []
        if r.get("url") and re.search("result|quarter", r.get("title") or "", re.I)
    ]
    release = next((r for r in candidates if host_path(r["url"]) in linked), None)
    print(f"release links: {len(candidates)} found, {1 if release else 0} on the page")
    if not release:
        raise RuntimeError("no earnings release link found on the page")

    # 4. The quarter's figures from the release, and whether the report states the same revenue.
    fin = await extract_json(release["url"], FINANCIALS_SCHEMA)
    revenue = fin.get("revenue_usd_millions")
    stated = [float(v) * (1000 if unit.lower() == "billion" else 1)
              for v, unit in re.findall(r"\$?\s?(\d+(?:\.\d+)?)\s*(billion|million)", report, re.I)]
    in_report = revenue is not None and any(abs(v - revenue) <= max(1, revenue * 0.01) for v in stated)
    print(f"release: {release.get('title')}")
    print(f"  {fin.get('period_label')}: revenue {revenue} USD m ({'matches the report' if in_report else 'not in the report'}), "
          f"GAAP net income {fin.get('gaap_net_income_usd_millions')} USD m, procedure growth {fin.get('worldwide_procedure_growth_pct')}%")
    total = sum(credits.values())
    print(f"credits: {total} (research {credits['research']}, extract.json {credits['extract_json']}, extract.markdown {credits['extract_markdown']})")


try:
    asyncio.run(main())
except Exception as err:
    sys.exit(str(err))
