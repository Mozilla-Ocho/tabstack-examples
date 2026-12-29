import json
import os
import sys
from datetime import date, timedelta
from urllib.parse import quote

from tabstack import APIError, Tabstack

if not os.environ.get("TABSTACK_API_KEY"):
    sys.exit("Set TABSTACK_API_KEY first.")

client = Tabstack()

# The search goes in the URL: one-way SFO to JFK, four weeks from today.
travel_date = (date.today() + timedelta(days=28)).isoformat()
query = f"Flights to JFK from SFO on {travel_date} one way economy"
url = f"https://www.google.com/travel/flights?q={quote(query)}&hl=en&curr=USD"

schema = {
    "type": "object",
    "properties": {
        "route": {"type": "string", "description": "Origin and destination as shown on the page"},
        "date": {"type": "string", "description": "Travel date as shown on the page"},
        "options": {
            "type": "array",
            "description": "The three cheapest options listed, cheapest first",
            "items": {
                "type": "object",
                "properties": {
                    "carrier": {"type": "string", "description": "Airline"},
                    "depart": {"type": "string"},
                    "arrive": {"type": "string"},
                    "stops": {"type": "string", "description": 'For example "Nonstop" or "1 stop"'},
                    "price": {"type": "string", "description": 'Price with currency, or "not shown"'},
                },
                "required": ["carrier", "depart", "arrive", "stops", "price"],
            },
        },
    },
    "required": ["route", "date", "options"],
}

try:
    raw = client.extract.with_raw_response.json(url=url, json_schema=schema, effort="max", nocache=True)
except APIError as error:
    sys.exit(f"Tabstack error: {error}")

fares = raw.parse()
if not fares.get("options"):
    # A consent page or a results list that did not render returns no options.
    sys.exit(f"No fares returned. Final URL: {raw.headers.get('x-tabstack-final-url')}")
print(json.dumps(fares, indent=2))
