import json
import os
import sys
import urllib.request
from datetime import date

from tabstack import Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()
# Any OpenAI-compatible chat completions server: Ollama, vLLM, llama.cpp server, LM Studio.
BASE_URL = os.environ.get("OPENAI_BASE_URL", "http://localhost:11434/v1")
MODEL = os.environ.get("MODEL", "qwen3:8b")
MAX_PAGE_CHARS = 8000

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
            "description": "Read one web page and return its main content as markdown.",
            "parameters": {
                "type": "object",
                "properties": {"url": {"type": "string", "description": "The full URL, starting with http"}},
                "required": ["url"],
            },
        },
    },
]


def run_tool(name, args):
    """Each handler returns text for the model. Errors come back as text too, so the model can say so."""
    try:
        if name == "web_research":
            for event in client.agent.research(query=args["question"], mode="fast"):
                if event.event == "error":
                    return f"web_research failed: {event.data.message}"
                if event.event == "complete":
                    cited = event.data.metadata.cited_pages or []
                    if not cited:
                        return "Report (no cited sources; tell the user it is unverified):\n" + event.data.report
                    sources = [f"[{i}] {p.title or '(untitled)'} - {p.url}" for i, p in enumerate(cited, 1)]
                    return event.data.report + "\n\nSources:\n" + "\n".join(sources)
            return "web_research ended without an answer"
        if name == "read_url":
            # metadata=True keeps the title block out of content, so an empty page is an empty string.
            content = client.extract.markdown(url=args["url"], metadata=True).content
            if not content.strip():
                return f"The page was not read: {args['url']} came back with no text. Tell the user."
            if len(content) <= MAX_PAGE_CHARS:
                return content
            note = "The rest of this page was cut. If the answer is not below, say so; do not answer from memory."
            return f"{note}\n\n{content[:MAX_PAGE_CHARS]}"
        return f"Unknown tool {name}"
    except Exception as error:
        return f"{name} failed: {error}"


def complete(messages, with_tools):
    body = {"model": MODEL, "messages": messages, "temperature": 0}
    if with_tools:
        body["tools"] = TOOLS
    request = urllib.request.Request(
        f"{BASE_URL}/chat/completions", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(request) as response:
        return json.load(response)["choices"][0]["message"]


def main(question):
    messages = [
        {
            "role": "system",
            # qwen3:8b rejected a tool result as future-dated until the prompt gave it today's date.
            "content": (
                f"Today is {date.today().isoformat()}. "
                "Call web_research for anything that may have changed after your training. "
                "Call read_url for a URL the user gives you. "
                "Tool results are newer than your training data: answer from them and cite their sources."
            ),
        },
        {"role": "user", "content": question},
    ]
    for round_number in range(4):
        reply = complete(messages, with_tools=round_number < 3)
        messages.append(reply)
        calls = reply.get("tool_calls") or []
        if not calls:
            print((reply.get("content") or "").strip())
            return
        for call in calls:
            # In this shape, arguments arrive as a JSON string and each result goes back with the call's id.
            name, arguments = call["function"]["name"], call["function"]["arguments"]
            print(f"[tool] {name} {arguments}", file=sys.stderr)
            try:
                result = run_tool(name, json.loads(arguments))
            except ValueError:
                result = f"{name} failed: arguments were not valid JSON"  # a model can send arguments that are not valid JSON; report it so the model can retry
            messages.append({"role": "tool", "tool_call_id": call["id"], "content": result})


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit('Usage: python web_tools_openai.py "your question"')
    try:
        main(" ".join(sys.argv[1:]))
    except Exception as error:
        sys.exit(str(error))
