"""Analyze my own 2026 Bluesky posts -> data/posts_findings.json.

Run from this directory: uv run --no-project python analyze_posts.py
Times are reported in America/Los_Angeles (profile location: Tacoma, WA).
"""
import json, re
from collections import Counter
from datetime import datetime, date, timedelta
from zoneinfo import ZoneInfo

ME = "zwlevonian.bsky.social"
ME_DID = "did:plc:fi73esdhzesw3xdqtzfsmt3g"
TZ = ZoneInfo("America/Los_Angeles")
# Reply parents that came back as notFoundPost; resolved via app.bsky.actor.getProfile on the DID.
DID_HANDLES = {
    "did:plc:pcqrtsjsezdtsaowiuuzzbmz": "shubhendu.bsky.social",
    "did:plc:2rbahqy4tyostvshkqjhab64": "nickchk.com",
    "did:plc:3md4muk42xbkpdgulfinoaxm": "(deactivated account)",
    # mention-facet DIDs not otherwise seen in the feed
    "did:plc:bfppgmqz6i2uwkm7ynoqigfw": "smbccomics.bsky.social",
    "did:plc:ifow34t4mgatlvmu5bnkdq27": "jevbot.bsky.social",
    "did:plc:rnqbjq2d3foqtef5ocqzneay": "pf-flyer.bsky.social",
}

feed = json.load(open("data/author_feed.json"))
profile = json.load(open("data/profile.json"))


def in_2026(ts):
    return ts.startswith("2026")


def url_of(p):
    rkey = p["uri"].rsplit("/", 1)[1]
    return f"https://bsky.app/profile/{ME}/post/{rkey}"


def local(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(TZ)


def describe_embed(p):
    """Return (kind, description dict) for the post's own embed view."""
    e = p.get("embed") or {}
    t = e.get("$type", "")
    out = {}
    kinds = []
    rec = None
    if "recordWithMedia" in t:
        rec = e["record"]["record"]
        media = e["media"]
    elif t.startswith("app.bsky.embed.record"):
        rec = e["record"]
        media = None
    else:
        media = e if e else None
    if rec is not None:
        kinds.append("quote")
        out["quoted_author"] = rec.get("author", {}).get("handle")
        out["quoted_text"] = rec.get("value", {}).get("text", "")
        qe = rec.get("embeds") or []
        for x in qe:
            if "images" in x:
                out["quoted_image_alts"] = [i.get("alt", "") for i in x["images"]]
            if "external" in x:
                out["quoted_link"] = {"title": x["external"].get("title"), "uri": x["external"].get("uri")}
    if media:
        mt = media.get("$type", "")
        if "images" in mt:
            kinds.append("images")
            out["image_alts"] = [i.get("alt", "") for i in media["images"]]
        elif "external" in mt:
            kinds.append("link")
            ex = media["external"]
            out["link"] = {"title": ex.get("title"), "uri": ex.get("uri"), "domain": domain(ex.get("uri", ""))}
        elif "video" in mt:
            kinds.append("video")
            out["video_alt"] = media.get("alt")
    return kinds, out


def domain(u):
    m = re.match(r"https?://([^/]+)", u or "")
    if not m:
        return None
    d = m.group(1).lower()
    return d[4:] if d.startswith("www.") else d


def post_links(p):
    """All external URLs in the user's own post: facet links + link-card."""
    urls = []
    for f in p["record"].get("facets", []) or []:
        for feat in f.get("features", []):
            if feat.get("$type") == "app.bsky.richtext.facet#link":
                urls.append(feat["uri"])
    kinds, desc = describe_embed(p)
    if "link" in desc and desc["link"]["uri"] not in urls:
        urls.append(desc["link"]["uri"])
    return urls


def mentions(p):
    out = []
    for f in p["record"].get("facets", []) or []:
        for feat in f.get("features", []):
            if feat.get("$type") == "app.bsky.richtext.facet#mention":
                out.append(feat["did"])
    return out


def hashtags(p):
    return [feat["tag"] for f in p["record"].get("facets", []) or [] for feat in f.get("features", [])
            if feat.get("$type") == "app.bsky.richtext.facet#tag"]


# ---------- split items ----------
reposts = [it for it in feed if "reason" in it and in_2026(it["reason"].get("indexedAt", ""))]
own = [it for it in feed if "reason" not in it and in_2026(it["post"]["record"]["createdAt"])]
own.sort(key=lambda it: it["post"]["record"]["createdAt"])

did_to_handle = dict(DID_HANDLES)
for it in feed:
    p = it["post"]
    did_to_handle[p["author"]["did"]] = p["author"]["handle"]
    for k in ("parent", "root"):
        a = (it.get("reply") or {}).get(k, {}).get("author")
        if a:
            did_to_handle[a["did"]] = a["handle"]
    _, d = describe_embed(p)


def parent_handle(it):
    par = it["post"]["record"]["reply"]["parent"]["uri"]
    did = par.split("/")[2]
    return did_to_handle.get(did, did)


rows = []
for it in own:
    p = it["post"]
    r = p["record"]
    kinds, desc = describe_embed(p)
    is_reply = "reply" in r
    ph = parent_handle(it) if is_reply else None
    rows.append(dict(
        it=it, p=p, text=r.get("text", ""), ts=r["createdAt"], dt=local(r["createdAt"]),
        is_reply=is_reply, self_reply=(ph == ME), parent=ph, kinds=kinds, desc=desc,
        likes=p.get("likeCount", 0), reposts=p.get("repostCount", 0), quotes=p.get("quoteCount", 0),
        replies=p.get("replyCount", 0), url=url_of(p), links=post_links(p),
    ))
for x in rows:
    x["score"] = x["likes"] + 2 * x["reposts"] + x["quotes"]

# ---------- totals ----------
n = len(rows)
top_level = [x for x in rows if not x["is_reply"]]
replies = [x for x in rows if x["is_reply"]]
self_replies = [x for x in replies if x["self_reply"]]
quote_posts = [x for x in rows if "quote" in x["kinds"]]
months = Counter(x["dt"].strftime("%Y-%m") for x in rows)
weekday = Counter(x["dt"].strftime("%A") for x in rows)
hours = Counter(x["dt"].hour for x in rows)
media_posts = Counter(k for x in rows for k in x["kinds"])

totals = {
    "timezone_note": "Local times use America/Los_Angeles (Pacific); profile bio says 'Tacoma, WA'. Hours/weekdays computed after conversion.",
    "date_range": "2026-01-01 to 2026-12-03 (data fetched 2026-12-03)",
    "posts_total_authored": n,
    "top_level_posts": len(top_level),
    "replies": len(replies),
    "replies_to_others": len(replies) - len(self_replies),
    "self_replies_thread_continuations": len(self_replies),
    "reposts": len(reposts),
    "quote_posts": len(quote_posts),
    "posts_with_images": media_posts.get("images", 0),
    "posts_with_link_cards": media_posts.get("link", 0),
    "posts_with_video": media_posts.get("video", 0),
    "likes_received": sum(x["likes"] for x in rows),
    "reposts_received": sum(x["reposts"] for x in rows),
    "quotes_received": sum(x["quotes"] for x in rows),
    "replies_received": sum(x["replies"] for x in rows),
    "likes_received_top_level_only": sum(x["likes"] for x in top_level),
    "likes_received_replies_only": sum(x["likes"] for x in replies),
    "avg_likes_per_post": round(sum(x["likes"] for x in rows) / n, 2),
    "median_likes_per_post": sorted(x["likes"] for x in rows)[n // 2],
    "posts_with_zero_likes": sum(1 for x in rows if x["likes"] == 0),
    "posts_per_month": dict(sorted(months.items())),
    "busiest_month": months.most_common(1)[0],
    "quietest_months": sorted([m for m, c in months.items() if c == min(months.values())]),
    "busiest_weekday": weekday.most_common(1)[0],
    "posts_per_weekday": dict(weekday.most_common()),
    "busiest_hour_local": hours.most_common(1)[0],
    "posts_per_hour_local": dict(sorted(hours.items())),
    "reposts_per_month": dict(sorted(Counter(it["reason"]["indexedAt"][:7] for it in reposts).items())),
    "profile_snapshot": {k: profile[k] for k in ("followersCount", "followsCount", "postsCount")},
}

# ---------- top posts ----------
def embed_summary(x):
    d = x["desc"]
    parts = []
    if "quoted_author" in d:
        s = f"Quotes @{d['quoted_author']}: \"{d['quoted_text']}\""
        if d.get("quoted_image_alts"):
            s += f" [quoted post image alt: {' | '.join(d['quoted_image_alts'])}]"
        if d.get("quoted_link"):
            s += f" [quoted post link: {d['quoted_link']['title']}]"
        parts.append(s)
    if "image_alts" in d:
        parts.append("Own image(s), alt text: " + " | ".join(d["image_alts"]))
    if "link" in d:
        parts.append(f"Link card: \"{d['link']['title']}\" ({d['link']['domain']})")
    if "video_alt" in d:
        parts.append(f"Video, alt: {d['video_alt']}")
    return " ; ".join(parts) or None


def post_card(x):
    return {
        "text": x["text"], "embed": embed_summary(x), "is_reply": x["is_reply"],
        "reply_to": x["parent"], "likes": x["likes"], "reposts": x["reposts"], "quotes": x["quotes"],
        "replies": x["replies"], "score": x["score"], "date": x["dt"].strftime("%Y-%m-%d"), "url": x["url"],
    }


ranked = sorted(rows, key=lambda x: -x["score"])
top_posts = [post_card(x) for x in ranked[:5]]
top_posts[0]["why_it_landed"] = (
    "A wordless quote of Dave Karpf's 'finance ate software' post, with a screenshot of a crisp, quotable "
    "passage ('With every new abundance, there will be a new scarcity... Look toward the scarcity, not the "
    "abundance') -- a self-contained idea that travels well; it drew the most reposts (10) of any post this year."
)

# ---------- themes (hand-assigned after reading every 2026 post; keys are createdAt minute prefixes) ----------
THEMES = [
    ("Live-Posting #AIMECon2026",
     "Turned a first-time trip to NCME's AI in Measurement & Education conference into a running feed of slides, papers, and stats.",
     ["2026-10-03T19:38", "2026-10-03T19:05", "2026-10-03T19:07", "2026-10-05T12:41", "2026-10-06T12:29",
      "2026-10-06T12:33", "2026-10-06T15:34", "2026-10-06T18:08", "2026-10-06T18:33", "2026-10-06T19:04",
      "2026-10-07T15:50", "2026-10-07T15:59", "2026-10-14T01:38"],
     ["Students don’t read writing feedback, and they don’t read AI writing feedback either!",
      "teachers include praise in 25% of their utterances"]),
    ("AI Goes to School",
     "Reading the research on how students and teachers actually use AI -- tutoring, feedback, literacy, CS pedagogy.",
     ["2026-01-15T23:46", "2026-02-03T18:02", "2026-02-11T23:22", "2026-03-31T15:39", "2026-06-14T16:41",
      "2026-09-11T15:29", "2026-10-06T15:34", "2026-10-06T18:08", "2026-10-06T18:33", "2026-10-06T19:04",
      "2026-10-07T15:50", "2026-10-07T15:59", "2026-10-10T01:27", "2026-10-28T19:50", "2026-11-06T21:03",
      "2026-01-28T04:34"],
     ["84% of undergrad students report using generative AI at least once a week.",
      "Fun paper. From 2011, but very relevant to the personality design of LLM tutors today."]),
    ("Wikipedia Detective",
     "Hoax-busting, Signpost-reading, and worrying about Wikipedia's 'network of trust'.",
     ["2026-01-10T18:25", "2026-02-03T18:02", "2026-02-19T19:23", "2026-02-21T21:03", "2026-03-04T23:39",
      "2026-03-29T19:37", "2026-09-26T15:13"],
     ["I uncovered a hoax article that was undiscovered for 17 years!",
      "Now immortalized on \"List of hoaxes on Wikipedia\""]),
    ("Agentic Tinkerer",
     "Hands-on with coding agents and models -- AGENTS.md, OpenCode, Gemma 4, Claude -- plus skeptical notes on how they're used.",
     ["2026-01-09T17:08", "2026-01-10T18:25", "2026-01-15T04:47", "2026-02-05T00:17", "2026-02-06T03:18",
      "2026-04-13T13:52", "2026-04-25T01:06", "2026-06-10T20:56", "2026-06-15T15:04", "2026-06-29T02:50",
      "2026-09-18T19:18", "2026-10-05T12:41", "2026-10-30T16:32", "2026-10-30T16:36", "2026-01-09T12:51"],
     ["Claude 4.6 had some harsh words today about its predecessors’ AGENTS.md",
      "Unfortunately, addictive for me in the same way Civilization is."]),
    ("Blog-to-Bluesky Pipeline",
     "Shipping small projects and write-ups -- a hoax hunt, a card trick, a links archive, a Gottlieb art bot -- and posting the link.",
     ["2026-01-09T17:08", "2026-02-19T19:23", "2026-04-04T21:28", "2026-06-15T15:04", "2026-06-29T02:50",
      "2026-06-29T15:37", "2026-07-05T20:39", "2026-10-14T01:38", "2026-11-27T15:08", "2026-12-01T16:35"],
     ["Animated a card trick that is secretly the Josephus problem.",
      "I created an art bot!"]),
    ("Pacific Northwest Snack Report",
     "The off-duty posts: banh mi, Mount Rainier, spice bags, latkes.",
     ["2026-11-14T22:59", "2026-11-14T23:12", "2026-04-16T01:18", "2026-01-07T12:48", "2026-04-05T02:52",
      "2026-01-24T22:22"],
     ["I have 100s of the same bad photo of Mount Rainier.", "Bahn mi posting"]),
]
by_min = {}
for x in rows:
    by_min.setdefault(x["ts"][:16], []).append(x)
themes = []
for name, desc, keys, ex in THEMES:
    matched = []
    for k in keys:
        assert k in by_min, k
        # several posts can share a minute (post + same-minute self-replies): count only the thread head
        cands = by_min[k]
        heads = [x for x in cands if not x["self_reply"]] or cands
        matched.append(heads[0])
    for e in ex:
        assert any(e in x["text"] for x in rows), e
    uniq = {x["url"]: x for x in matched}
    themes.append({"name": name, "description": desc, "count": len(uniq), "examples": ex,
                   "likes_total": sum(x["likes"] for x in uniq.values())})

# ---------- people ----------
reply_to = Counter(x["parent"] for x in replies if not x["self_reply"])
quoted = Counter(x["desc"]["quoted_author"] for x in quote_posts)
mentioned = Counter(did_to_handle.get(d, d) for x in rows for d in mentions(x["p"]))
combined = Counter()
for c in (reply_to, quoted, mentioned):
    for h, v in c.items():
        if h != ME:
            combined[h] += v
people = {
    "replied_to_most": reply_to.most_common(10),
    "quoted_most": [q for q in quoted.most_common(10)],
    "mentioned": mentioned.most_common(10),
    "combined_interactions_top": combined.most_common(10),
    "unique_accounts_replied_to": len(reply_to),
    "unique_accounts_quoted_excl_self": len([h for h in quoted if h != ME]),
    "note": "Replies to self (thread continuations) excluded from replied_to_most. Quotes of own posts count under quoted_most as the user's handle.",
}

# ---------- links ----------
dom = Counter()
for x in rows:
    for u in set(post_links(x["p"])):
        d = domain(u)
        if d and d not in ("bsky.app", "agents.md"):  # AGENTS.md got auto-linked as a domain
            dom[d] += 1
blog = [x for x in rows if any("levon003.github.io" in u for u in x["links"])]
links = {
    "top_domains": dom.most_common(12),
    "note": "Counts posts linking a domain (facet links + link cards in the user's own post); bsky.app profile/post links excluded.",
    "own_blog_plugs": len(blog),
    "own_blog_posts": [{"date": x["dt"].strftime("%Y-%m-%d"), "text": x["text"], "blog_url": [u for u in x["links"] if "levon003" in u],
                        "likes": x["likes"], "url": x["url"]} for x in blog],
}

# ---------- fun facts ----------
STOP = set("""a an the and or but if of to in on at for with from by as is are was were be been being it its it's this that
these those i i'm i've i'd me my we our you your he she they them their his her not no so do does did have has had just
about than then there here what which who whom how why when where can could would should will may might more most much very
also too some any all one into out up over only even still like s t re ve ll d m don’t i’m it’s that’s isn’t can’t i’ve""".split())
words = Counter()
for x in rows:
    t = re.sub(r"\S+\.\S+/\S*|https?://\S+|@\S+|#\S+", " ", x["text"].lower())
    for w in re.findall(r"[a-z][a-z’'\-]+", t):
        w = w.strip("’'-")
        if w and w not in STOP and len(w) > 2:
            words[w] += 1
longest = max(rows, key=lambda x: len(x["text"]))
shortest = [x for x in rows if x["text"].strip() and len(x["text"].strip()) <= 4]
days = sorted({x["dt"].date() for x in rows})
best, cur, best_end = 1, 1, days[0]
for a, b in zip(days, days[1:]):
    cur = cur + 1 if (b - a).days == 1 else 1
    if cur > best:
        best, best_end = cur, b
gaps = [((b - a).days, a, b) for a, b in zip(days, days[1:])]
longest_gap = max(gaps)
busiest_day = Counter(x["dt"].date() for x in rows).most_common(1)[0]
empty_text = [x for x in rows if not x["text"].strip()]
hashtag_counts = Counter(h for x in rows for h in hashtags(x["p"]))
late_night = [x for x in rows if 0 <= x["dt"].hour < 5]
claude_mentions = [x for x in rows if "claude" in x["text"].lower()]

fun_facts = [
    {"fact": f"Longest post: {len(longest['text'])} characters (Bluesky's limit is 300) -- and it was also the very first post of 2026, a New Year's morning reply to @{longest['parent']} about LLM art." if longest is rows[0] else f"Longest post: {len(longest['text'])} characters.",
     "text": longest["text"], "url": longest["url"]},
    {"fact": f"Most-used word (stopwords removed): '{words.most_common(1)[0][0]}' ({words.most_common(1)[0][1]} times). Runners-up: " + ", ".join(f"{w} ({c})" for w, c in words.most_common(8)[1:]),
     "top_words": words.most_common(20)},
    {"fact": f"First post of 2026: {rows[0]['dt'].strftime('%b %-d, %-I:%M %p')} PT, a reply to @{rows[0]['parent']}: \"{rows[0]['text']}\". Last (so far): {rows[-1]['dt'].strftime('%b %-d')} -- \"{rows[-1]['text'][:60]}...\"",
     "first_url": rows[0]["url"], "last_url": rows[-1]["url"]},
    {"fact": f"Busiest single day: {busiest_day[0]:%b %-d} with {busiest_day[1]} posts (AIME-Con day 2). Longest daily streak: {best} days, ending {best_end:%b %-d}.",
     "busiest_day": str(busiest_day[0]), "streak_days": best, "streak_end": str(best_end)},
    {"fact": f"Longest silence: {longest_gap[0]} days without a post, {longest_gap[1]:%b %-d} to {longest_gap[2]:%b %-d}.",
     "gap_days": longest_gap[0]},
    {"fact": f"{len(empty_text)} posts had no text at all -- including the year's #1 post (a wordless quote of Dave Karpf).",
     "urls": [x["url"] for x in empty_text]},
    {"fact": "Only one hashtag all year: " + ", ".join(f"#{h}, used {c} times" for h, c in hashtag_counts.most_common()) + ", all during the conference.",
     "hashtags": hashtag_counts.most_common()},
    {"fact": f"{len(late_night)} posts went out between midnight and 5 AM Pacific.",
     "note": "All four are 4-5 AM PT between Jan 1 and Jan 9 (12:28-12:51 UTC) -- possibly travel/another timezone over the holidays; treat as uncertain."},
    {"fact": f"Named Claude in {len(claude_mentions)} posts (Sonnet 4.5, Claude 4.6, Opus, Opus 5.5).",
     "urls": [x["url"] for x in claude_mentions]},
    {"fact": f"{totals['posts_with_zero_likes']} of {n} posts got zero likes; the median post got {totals['median_likes_per_post']}. The top 5 posts earned {sum(p['likes'] for p in top_posts)} of {totals['likes_received']} likes ({round(100*sum(p['likes'] for p in top_posts)/totals['likes_received'])}%)."},
]

out = {
    "generated": "2026-12-03",
    "handle": ME,
    "totals": totals,
    "top_posts": top_posts,
    "top_posts_note": "Score = likes + 2*reposts + quotes, over all authored 2026 posts (top-level and replies). Counts as of fetch on 2026-12-03.",
    "themes": themes,
    "themes_note": "Hand-assigned after reading all 2026 posts; a post can belong to multiple themes; ~half of posts (mostly one-off conversational replies) fit no theme.",
    "people": people,
    "links": links,
    "fun_facts": fun_facts,
}
json.dump(out, open("data/posts_findings.json", "w"), indent=2, ensure_ascii=False, default=str)
print(json.dumps(out, indent=1, ensure_ascii=False, default=str)[:12000])
