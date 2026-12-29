import json
import os
import re
import sys
import time
import urllib.request

from tabstack import APIError, Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
MODEL = os.environ.get("OLLAMA_MODEL", "qwen3:8b")
MAX_PAGE_CHARS = 12_000

# Plain JSON Schema tool definitions in the OpenAI and Ollama shape.
TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "docs_lookup",
            "description": (
                "Look up current library or API documentation on the live web and get a short cited answer. "
                "Use it when your training data may be stale: a current signature, whether an API is deprecated, "
                "or which version introduced something. Takes several seconds."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "question": {"type": "string", "description": "One specific question about a library or API."},
                    "library": {"type": "string", "description": "Library or language, with a version if known."},
                },
                "required": ["question"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "fetch_docs_page",
            "description": "Read one documentation page you already have the URL for, as markdown.",
            "parameters": {
                "type": "object",
                "properties": {"url": {"type": "string", "description": "Full https URL of the docs page."}},
                "required": ["url"],
            },
        },
    },
]


def docs_lookup(question, library=None):
    """One fast research call. Yes or no questions get a verdict line first."""
    query = (
        f"{question}{f' ({library})' if library else ''}\n\n"
        "Answer for a developer writing code today. Prefer official documentation and release notes. "
        'If this is a yes or no question, start with one line "VERDICT: yes", "VERDICT: no" or "VERDICT: unclear". '
        "Keep it under 200 words."
    )
    for event in client.agent.research(query=query, mode="fast"):
        if event.event == "error":
            raise RuntimeError(f"research failed: {event.data.message}")
        if event.event == "complete":
            report = event.data.report
            match = re.search(r"VERDICT:\s*\**\s*(yes|no|unclear)\b", report, re.I)
            cited = event.data.metadata.cited_pages or []
            sources = [f"[{i}] {p.title or '(untitled)'} - {p.url}" for i, p in enumerate(cited, 1)]
            return json.dumps({"verdict": match.group(1).lower() if match else None, "answer": report, "sources": sources})
    raise RuntimeError("research stream ended before the complete event")


def fetch_docs_page(url, effort=None):
    """One markdown extract call. Pages that fail with a nesting-depth error get one retry at effort max."""
    try:
        options = {"effort": effort} if effort else {}
        raw = client.extract.with_raw_response.markdown(url=url, **options)
    except APIError as error:
        if "nesting depth" in str(error) and not effort:
            print(f"[retry] {url} at effort max", file=sys.stderr)
            return fetch_docs_page(url, "max")
        raise
    # A missing page can come back as 200 with the site's "not found" text; check the origin status.
    origin = int(raw.headers.get("x-tabstack-origin-status") or 0)
    if origin >= 400:
        return json.dumps({"error": f"the site answered {origin}"})
    content = raw.parse().content
    return json.dumps({"url": url, "truncated": len(content) > MAX_PAGE_CHARS, "markdown": content[:MAX_PAGE_CHARS]})


def chat(messages, with_tools):
    body = {
        "model": MODEL,
        "messages": messages,
        "stream": False,
        # With thinking off, qwen3:8b often answers API questions from memory without calling a tool.
        "think": True,
        "options": {"temperature": 0},
    }
    if with_tools:
        body["tools"] = TOOLS
    request = urllib.request.Request(
        f"{OLLAMA_URL}/api/chat", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(request) as response:
        return json.load(response)["message"]


SYSTEM = (
    "You are a coding agent. Your training data may be out of date. Before you answer any question about "
    "whether a library API exists, is deprecated or has changed, call docs_lookup, even if you think you know. "
    "If you have a docs URL and need an exact signature, call fetch_docs_page. "
    "Base your answer on the tool results, follow the verdict when there is one, and cite the source URLs."
)


def run(task):
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": task}]
    for step in range(5):
        reply = chat(messages, with_tools=step < 4)
        messages.append(reply)
        calls = reply.get("tool_calls") or []
        if not calls:
            print(reply["content"].strip())
            return
        for call in calls:
            name, args = call["function"]["name"], call["function"]["arguments"]
            started = time.monotonic()
            try:
                if name == "docs_lookup":
                    result = docs_lookup(args["question"], args.get("library"))
                elif name == "fetch_docs_page":
                    result = fetch_docs_page(args["url"])
                else:
                    result = json.dumps({"error": f"unknown tool {name}"})
            except Exception as error:
                result = json.dumps({"error": str(error)})
            print(f"[tool] {name} {json.dumps(args)} {time.monotonic() - started:.1f}s", file=sys.stderr)
            messages.append({"role": "tool", "tool_name": name, "content": result})


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit('Usage: python docs_agent.py "your coding task"')
    try:
        run(" ".join(sys.argv[1:]))
    except Exception as error:
        sys.exit(str(error))
