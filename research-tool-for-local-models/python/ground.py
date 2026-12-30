import json
import os
import re
import sys
import urllib.request

from tabstack import Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
MODEL = os.environ.get("OLLAMA_MODEL", "qwen3:8b")
MAX_PAGE_CHARS = 8000  # keep one page inside an 8B model's context

SYSTEM = (
    "You are a helpful assistant running on the user's own machine. You have two tools. "
    "Call web_research for questions about current events, dates, versions, prices, "
    "or anything that may have changed after your training. "
    "Call read_url when the user gives you a URL, with that exact URL. "
    "When you used a tool, answer only from its result and cite the source for each fact. "
    "Do not call a tool for arithmetic or general knowledge that does not change."
)

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "web_research",
            "description": "Research a question on the live web. Returns a short report with numbered, cited sources.",
            "parameters": {
                "type": "object",
                "properties": {"question": {"type": "string", "description": "The question to research"}},
                "required": ["question"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_url",
            "description": "Read one web page the user gave you and return its main content as markdown.",
            "parameters": {
                "type": "object",
                "properties": {"url": {"type": "string", "description": "The full URL, starting with http"}},
                "required": ["url"],
            },
        },
    },
]


def web_research(question, sources):
    """One fast research call. Sources are numbered after any from earlier calls."""
    for event in client.agent.research(query=question, mode="fast"):
        if event.event == "error":
            raise RuntimeError(f"research failed: {event.data.message}")
        if event.event == "complete":
            offset = len(sources)
            cited = event.data.metadata.cited_pages or []
            sources.extend({"url": p.url, "title": p.title or "(untitled)"} for p in cited)
            if not cited:
                return "Report (no cited sources; tell the user it is unverified):\n" + event.data.report
            report = re.sub(r"\[(\d+)\]", lambda m: f"[{int(m.group(1)) + offset}]", event.data.report)
            lines = [f"[{offset + i}] {p.title or '(untitled)'} - {p.url}" for i, p in enumerate(cited, 1)]
            return "Report:\n" + report + "\n\nSources:\n" + "\n".join(lines)
    raise RuntimeError("research stream ended before the complete event")


def read_url(url, sources):
    """One markdown extract call, trimmed to fit an 8B model's context."""
    page = client.extract.markdown(url=url, metadata=True)
    if not page.content.strip():
        return f"The page was not read: {url} came back with no text. Tell the user."
    title = (page.metadata.title if page.metadata else None) or url
    cut = len(page.content) > MAX_PAGE_CHARS
    sources.append({"url": url, "title": f"{title} (only the first {MAX_PAGE_CHARS} characters were read)" if cut else title})
    note = "The rest of this page was cut. If the answer is not below, say so; do not answer from memory.\n" if cut else ""
    return f"URL: {url}\nTitle: {title}\n{note}\n{page.content[:MAX_PAGE_CHARS]}"


def chat(messages, with_tools):
    body = {
        "model": MODEL,
        "messages": messages,
        "stream": False,
        "think": False,  # qwen3 thinks by default; off keeps a turn short
        "options": {"temperature": 0},
    }
    if with_tools:
        body["tools"] = TOOLS
    request = urllib.request.Request(
        f"{OLLAMA_URL}/api/chat",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request) as response:
        return json.load(response)["message"]


def ask(question):
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": question}]
    sources = []

    # Up to three rounds of tool calls; the fourth request offers no tools, so the model answers.
    for round_number in range(4):
        reply = chat(messages, with_tools=round_number < 3)
        messages.append(reply)
        calls = reply.get("tool_calls") or []
        if not calls:
            print(reply["content"].strip())
            break
        for call in calls:
            name, args = call["function"]["name"], call["function"]["arguments"]
            print(f"[tool] {name} {json.dumps(args)}", file=sys.stderr)
            try:
                if name == "web_research":
                    result = web_research(args["question"], sources)
                elif name == "read_url":
                    result = read_url(args["url"], sources)
                else:
                    result = f"Unknown tool {name}"
            except Exception as error:
                result = f"The {name} tool failed: {error}. Tell the user you could not reach the web."
            messages.append({"role": "tool", "tool_name": name, "content": result})

    # Print the sources from the tool results, so citations survive even when the model drops them.
    if sources:
        print("\nSources:")
        for i, source in enumerate(sources, 1):
            print(f"[{i}] {source['title']} - {source['url']}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit('Usage: python ground.py "your question"')
    try:
        ask(" ".join(sys.argv[1:]))
    except Exception as error:
        sys.exit(str(error))
