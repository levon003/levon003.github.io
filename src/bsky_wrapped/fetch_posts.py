"""Fetch my own Bluesky posts/reposts (public API, no auth) into data/author_feed.json."""
import json, time, urllib.request, urllib.parse
ACTOR = "zwlevonian.bsky.social"
BASE = "https://public.api.bsky.app/xrpc/"
def get(method, **params):
    url = BASE + method + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "bsky-wrapped-script"})
    with urllib.request.urlopen(req) as r:
        return json.load(r)
items, cursor = [], None
while True:
    p = {"actor": ACTOR, "limit": 100, "filter": "posts_with_replies"}
    if cursor: p["cursor"] = cursor
    d = get("app.bsky.feed.getAuthorFeed", **p)
    items += d["feed"]
    cursor = d.get("cursor")
    oldest = d["feed"][-1]["post"]["indexedAt"] if d["feed"] else ""
    print(len(items), oldest)
    if not cursor or not d["feed"] or oldest < "2025-12-01": break
    time.sleep(0.3)
json.dump(items, open("data/author_feed.json", "w"))
json.dump(get("app.bsky.actor.getProfile", actor=ACTOR), open("data/profile.json", "w"))
