import json
import os
import re
import sys

from tabstack import APIStatusError, Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()
TOPIC = sys.argv[1] if len(sys.argv) > 1 else (
    "How are content marketing teams measuring their visibility in AI answer engines?"
)
MAX_INSTRUCTIONS = 20_000  # generate.json returns 400 above this

OUTLINE_SCHEMA = {
    "type": "object",
    "required": ["working_title", "angle", "sections"],
    "properties": {
        "working_title": {"type": "string", "description": "Draft article title, under 70 characters"},
        "angle": {"type": "string", "description": "One sentence: the point of view the article takes"},
        "sections": {
            "type": "array", "minItems": 4, "maxItems": 7,
            "items": {
                "type": "object",
                "required": ["heading", "key_points"],
                "properties": {
                    "heading": {"type": "string"},
                    "key_points": {
                        "type": "array", "minItems": 1, "maxItems": 4,
                        "items": {
                            "type": "object",
                            "required": ["claim", "source_ids"],
                            "properties": {
                                "claim": {"type": "string", "description": "A factual claim taken from the research notes"},
                                "source_ids": {"type": "array", "items": {"type": "integer"}, "description": "Numbers of the SOURCES entries that support the claim"},
                            },
                        },
                    },
                },
            },
        },
    },
}


# 1. Research: a cited report in markdown, with [n] markers that point to cited_pages[n - 1].
def research(query):
    for event in client.agent.research(query=query, mode="fast"):
        if event.event == "error":
            raise RuntimeError(f"research failed: {event.data.message}")
        if event.event == "complete":
            return event.data
    raise RuntimeError("research stream ended without a complete event")


# Page text, lowercased with thousands separators removed, so "1,200" on the page matches "1200".
pages = {}


def page_text(url):
    if url not in pages:
        try:
            content = client.extract.markdown(url=url).content or ""
            pages[url] = re.sub(r"(\d),(?=\d{3}\b)", r"\1", content.lower())
        except Exception:
            pages[url] = None  # a page that cannot be read has no text, so its numbers count as not found
    return pages[url]


def numbers_in(claim):
    # Numbers in a claim, without single digits and years: those appear on almost any page.
    found = []
    for n in re.findall(r"\d[\d,.]*", claim):
        n = re.sub(r",(?=\d{3}\b)", "", re.sub(r"[.,]$", "", n))
        if not re.fullmatch(r"\d", n) and not re.fullmatch(r"(19|20)\d\d", n) and n not in found:
            found.append(n)
    return found


def on_page(text, n):
    return re.search(rf"(?<![\d.]){re.escape(n)}(?![\d]|\.\d)", text) is not None


try:
    result = research(TOPIC)
    cited = result.metadata.cited_pages or []
    actions = result.usage.actions if result.usage else None
    if not cited:
        raise RuntimeError("research returned no cited pages")
    print(f"research: {len(cited)} cited pages, {actions or 'n/a'} action(s)")

    # 2. generate.json takes a URL, not text: the report and the numbered sources ride in instructions.
    sources = "\n".join(f"[{i + 1}] {p.title or '(untitled)'} | {p.url}" for i, p in enumerate(cited))
    rules = "\n".join([
        "Draft an article outline for content marketers.",
        "Use ONLY the RESEARCH NOTES and SOURCES below as facts; the page at the URL is source [1].",
        "source_ids must list the SOURCES numbers behind each claim. Do not invent statistics or sources.",
    ])
    head = f"{rules}\n\nSOURCES:\n{sources}\n\nRESEARCH NOTES:\n"
    if len(head) >= MAX_INSTRUCTIONS:
        raise RuntimeError("rules and sources alone exceed the instructions cap")
    instructions = head + result.report[: MAX_INSTRUCTIONS - len(head)]
    outline = client.generate.json(url=cited[0].url, json_schema=OUTLINE_SCHEMA, instructions=instructions)
    print(f'outline: "{outline["working_title"]}", {len(outline["sections"])} sections')

    # 3. Check: every source number maps to a cited page, and every number in a claim is on a page it cites.
    bad_ids = 0
    unsupported = 0
    for section in outline["sections"]:
        for point in section["key_points"]:
            urls = [cited[i - 1].url if 1 <= i <= len(cited) else None for i in point["source_ids"]]
            bad_ids += urls.count(None)
            for n in numbers_in(point["claim"]):
                texts = [page_text(u) for u in urls if u]
                found = any(t and on_page(t, n) for t in texts)
                if not found:
                    unsupported += 1
                print(f'  {"on page " if found else "NOT FOUND"} {n}  "{point["claim"][:70]}"')
    print(f"checks: {bad_ids} invalid source numbers, {unsupported} numbers not found on a cited page")
    # Credits: 250 per fast research action, 100 per generate.json call, 10 per extract.markdown call.
    print(f"credits: {250 * (actions or 1) + 100 + 10 * len(pages)}")
    print(json.dumps(outline["sections"][0], indent=2))
    sys.exit(2 if bad_ids or unsupported else 0)
except APIStatusError as err:
    sys.exit(f"{err.status_code} {err.message}")
except RuntimeError as err:
    sys.exit(str(err))
except Exception as err:  # for example a KeyError when the outline is missing a field
    sys.exit(f"{type(err).__name__}: {err}")
