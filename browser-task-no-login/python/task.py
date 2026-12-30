import json
import os
import re
import sys
import time

from tabstack import APIError, Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()

READ_ONLY = (
    "Browse and read only. Do not sign in, create an account, book, buy, pay, "
    "or enter personal or payment details."
)

# The values this script may give the agent, matched against each requested field's label.
# A required field with no match (a CAPTCHA, anything personal) cancels the request.
ANSWERS = [(re.compile(r"pin|game", re.I), "000000")]


def field_value(field):
    return next((value for pattern, value in ANSWERS if pattern.search(field.label)), None)


def answer(request_id, fields):
    """Answer a form request with known values, or cancel it so the agent stops instead of waiting."""
    values = [(f, field_value(f)) for f in fields]
    if any(f.required and v is None for f, v in values):
        client.agent.automate_input(request_id, cancelled=True)
        print(f"  answered {json.dumps({'cancelled': True})}")
        return
    replies = [{"ref": f.ref, "value": v} for f, v in values if v is not None]
    client.agent.automate_input(request_id, fields=replies)
    print(f"  answered {json.dumps({'fields': replies})}")


def main():
    started = time.monotonic()
    elapsed = lambda: f"{time.monotonic() - started:.1f}s"
    stream = client.agent.automate(
        task=(
            "Ask me for a game PIN, enter it in the game PIN field, press Enter, and report exactly "
            "what the site says. Do not enter a nickname or join any game."
        ),
        url="https://kahoot.it/",
        guardrails=f"{READ_ONLY} The only value you may type is the game PIN I give you.",
        interactive=True,
        max_iterations=20,
    )
    for event in stream:
        data = event.data
        if event.event == "agent:action":
            value = f' "{data.value}"' if data.value else ""
            print(f"[{elapsed()}] action {data.action}{value}")
        elif event.event in ("interactive:form_data:request", "interactive:form_data:error"):
            # A form error asks for the values again; it needs a reply too.
            print(f"[{elapsed()}] {event.event}: {', '.join(f.label for f in data.fields)}")
            answer(data.request_id, data.fields)
        elif event.event == "error":
            error = getattr(data, "error", None) or data
            code = getattr(error, "code", None)
            sys.exit(f"task runner failed: {f'{code}: ' if code else ''}{getattr(error, 'message', None) or data}")
        elif event.event == "complete":
            # complete is the last event. task:completed arrives first even when the task failed,
            # so read the outcome here.
            actions = int(data.stats.actions) if data.stats else None
            print(f"[{elapsed()}] complete success={data.success} actions={actions}")
            if data.success:
                print(data.final_answer)
                return
            code = data.error.code if data.error else None
            sys.exit(" ".join(part for part in ("Stopped:", code, data.final_answer) if part))
    sys.exit("automate stream ended before the complete event")


if __name__ == "__main__":
    try:
        main()
    except APIError as error:
        sys.exit(f"Tabstack error: {error}")
