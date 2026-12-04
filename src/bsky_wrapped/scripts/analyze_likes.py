"""Analyze 2026 Bluesky likes from _data/bsky_likes.yml -> data/likes_stats.json.

Computes every number used in likes_findings.json. Qualitative characterizations
(account blurbs, theme names) were written by reading samples of post_text and are
added in build_likes_findings.py.

Run: uv run --no-project --with pyyaml python scripts/analyze_likes.py
"""
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).parent))
from load_likes import load  # noqa: E402

TZ = ZoneInfo("America/Los_Angeles")  # profile says Tacoma, WA
YEAR = 2026
OUT = Path(__file__).resolve().parent.parent / "data" / "likes_stats.json"
SELF_DID = "did:plc:fi73esdhzesw3xdqtzfsmt3g"


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def local(s):
    return ts(s).astimezone(TZ)


def uris(e):
    return e.get("all_post_uris") or [e["post_uri"]]


def did_of(uri):
    return uri.split("/")[2]


# ---------------------------------------------------------------- domains
def norm_domain(url):
    host = urlparse(url).netloc.lower().split(":")[0].removeprefix("www.")
    if host.endswith(".substack.com") or host == "substack.com":
        return "substack.com"
    if host.endswith(".github.io"):
        return "github.io"
    if host in ("youtu.be", "m.youtube.com"):
        return "youtube.com"
    if host in ("xcancel.com", "twitter.com", "mobile.twitter.com", "fxtwitter.com"):
        return "x.com"
    if host.endswith(".wordpress.com"):
        return "wordpress.com"
    if host == "gist.github.com":
        return "github.com"
    if host.endswith(".medium.com"):
        return "medium.com"
    if host in ("en.wikipedia.org", "en.m.wikipedia.org"):
        return "wikipedia.org"
    return host


PAPER_HOSTS = {"arxiv.org", "doi.org", "osf.io", "nber.org", "papers.ssrn.com", "dl.acm.org",
               "nature.com", "science.org", "sciencedirect.com", "journals.sagepub.com",
               "link.springer.com", "cambridge.org", "aclanthology.org", "openreview.net",
               "biorxiv.org", "medrxiv.org", "psyarxiv.com", "pnas.org", "academic.oup.com",
               "tandfonline.com", "onlinelibrary.wiley.com", "edworkingpapers.com", "ssrn.com",
               "researchgate.net", "jstor.org", "plos.org", "journals.plos.org", "eric.ed.gov",
               "annualreviews.org", "aeaweb.org", "pubmed.ncbi.nlm.nih.gov", "ncbi.nlm.nih.gov"}
NEWS_HOSTS = {"nytimes.com", "theatlantic.com", "wired.com", "bloomberg.com", "wsj.com",
              "theguardian.com", "404media.co", "arstechnica.com", "washingtonpost.com",
              "chalkbeat.org", "quantamagazine.org", "theverge.com", "ft.com", "reuters.com",
              "apnews.com", "npr.org", "techpolicy.press", "economist.com", "vox.com",
              "theinformation.com", "axios.com", "politico.com", "bbc.com", "bbc.co.uk",
              "newyorker.com", "nbcnews.com", "cnn.com", "the74million.org", "educationnext.org",
              "insidehighered.com", "chronicle.com", "theargumentmag.com", "semafor.com",
              "businessinsider.com", "latimes.com", "propublica.org", "slate.com", "time.com",
              "fortune.com", "cnbc.com", "platformer.news", "nymag.com", "theconversation.com",
              "edweek.org", "hechingerreport.org", "liberalcurrents.com", "thepointmag.com"}
VIDEO_HOSTS = {"youtube.com", "vimeo.com", "tiktok.com", "twitch.tv"}
CODE_HOSTS = {"github.com", "huggingface.co", "gitlab.com", "pypi.org", "codeberg.org",
              "tangled.sh", "tangled.org", "npmjs.com"}
SOCIAL_HOSTS = {"x.com", "reddit.com", "threads.net", "linkedin.com", "mastodon.social",
                "news.ycombinator.com", "instagram.com", "lesswrong.com"}
BLOG_HOSTS = {"substack.com", "medium.com", "wordpress.com", "github.io", "simonwillison.net",
              "statmodeling.stat.columbia.edu", "interconnects.ai", "danluu.com", "argmin.net",
              "programmablemutter.com", "honnibal.dev", "lucumr.pocoo.org", "borretti.me",
              "seangoedecke.com", "blog.andymasley.com", "dynomight.net", "blogspot.com"}

TYPE_BY_ITEM = {
    "preprint": "papers", "journalArticle": "papers", "conferencePaper": "papers",
    "report": "papers", "thesis": "papers", "bookSection": "papers", "book": "papers",
    "dataset": "papers",
    "blogPost": "blog posts",
    "newspaperArticle": "news", "magazineArticle": "news",
    "videoRecording": "video", "podcast": "video",
    "computerProgram": "code",
    "forumPost": "social/other",
    "encyclopediaArticle": "social/other",
}


def link_type(link):
    dom = norm_domain(link["url"])
    path = urlparse(link["url"]).path.lower()
    # domain overrides first: citoid labels arXiv/GitHub pages inconsistently
    if dom in PAPER_HOSTS or path.endswith(".pdf"):
        return "papers"
    if dom in CODE_HOSTS:
        return "code"
    if dom in VIDEO_HOSTS:
        return "video"
    it = (link.get("citoid") or {}).get("item_type")
    if it in TYPE_BY_ITEM:
        return TYPE_BY_ITEM[it]
    if dom in NEWS_HOSTS:
        return "news"
    if dom in BLOG_HOSTS or "/blog" in path or dom.startswith("blog."):
        return "blog posts"
    if dom in SOCIAL_HOSTS:
        return "social/other"
    return "other web pages"


ARXIV_RE = re.compile(r"arxiv\.org/(?:abs|pdf|html)/(\d{4}\.\d{4,5})")


def link_key(url):
    m = ARXIV_RE.search(url)
    if m:
        return "arxiv:" + m.group(1)
    p = urlparse(url)
    key = p.netloc.lower().removeprefix("www.").removeprefix("m.") + p.path.rstrip("/")
    if p.query:
        key += "?" + p.query
    return key.lower()


def link_title(link):
    c = link.get("citoid") or {}
    return c.get("title") or link.get("card_title") or link["url"]


# ---------------------------------------------------------------- themes
# Theme assignment is hierarchical (see primary_theme). Regexes were tuned by reading
# random samples of classified posts.
R = lambda p: re.compile(p, re.I)
AI_RE = R(r"\b(ai|a\.i\.|llms?|language models?|claude|opus|sonnet|haiku|fable|mythos|gpt[-\w.]*|"
          r"chatgpt|openai|anthropic|gemini|gemma|qwen|deepseek|kimi|minimax|mistral|llama|glm|"
          r"grok|astra|jev|muse|codex|copilot|open.?weights?|benchmarks?|leaderboard|pelicans?|"
          r"frontier models?|ai labs?|data ?cent(er|re)s?|chatbots?|slop|genai|generative|"
          r"agi|asi|superintelligen\w*|alignment|misalign\w*|agentic|coding agents?|"
          r"vibe.?cod\w*|transformers?|neural|deep learning|machine learning|ml|rlhf|"
          r"hugging ?face|pangram|prompts?|prompting|inference|reasoning models?|model weights)\b")
SCHOOL_RE = R(r"\b(teachers?|teaching|students?|schools?|classrooms?|tutor\w*|edtech|ed-tech|"
              r"curricul\w*|homework|k-12|test scores|naep|pedagog\w*|syllab\w*|"
              r"education\w*|chalkbeat|learning outcomes|grade inflation|literacy|"
              r"kindergarten|preschool|absenteeism|attendance|homeschool\w*)\b")
ACADEMIA_RE = R(r"\b(paper|papers|preprint|arxiv|peer.?review\w*|reviewers?|journals?|"
                r"replicat\w*|rcts?|randomi[sz]ed|regression|statistic\w*|odds ratios?|"
                r"causal|p-hack\w*|survey|dataset|phd|academi\w*|professors?|faculty|"
                r"research\w*|scientists?|science|erd[őo]s|theorem|proofs?|mathematic\w*|"
                r"math|conference|neurips|iclr|facct|chi|study|studies|evidence|"
                r"working paper|meta-analys\w*|bayesian|priors?|estimates?|experiment\w*|"
                r"economists?|psycholog\w*|sociolog\w*|linguist\w*|historians?|"
                r"literary|humanities|scholar\w*|citations?|wikipedia)\b")
CODE_RE = R(r"\b(claude code|codex|coding|code|agents?|harness\w*|opencode|cursor|"
            r"code review|pull requests?|prs?|repo|github|programming|programmers?|"
            r"software|engineers?|engineering|developers?|rust|python|typescript|css|html|"
            r"javascript|debug\w*|codebase|open.?source|skills?|mcp|api|cli|terminal|"
            r"compiler|bugs?|vulnerabilit\w*|security|supply chain)\b")
MINDS_RE = R(r"\b(alignment|misalign\w*|aligned|persona\w*|consciou\w*|sentien\w*|qualia|"
             r"welfare|roleplay\w*|role-play\w*|interpretab\w*|sycophan\w*|decepti\w*|"
             r"sabotage|eval awareness|existential|x-?risk|superintelligen\w*|agi|asi|rsi|"
             r"self-improv\w*|doom\w*|safety|anthropomorph\w*|minds?|soul|self-portraits?|"
             r"shoggoth|feelings?|emotions?|introspect\w*|personality|character|weird|"
             r"existential risk|sentience|moral patient\w*|paperclip|scheming|"
             r"jailbreak\w*|hack\w*|refus\w*|exfiltrat\w*|noided|okay)\b")
POLITICS_RE = R(r"\b(trump\w*|democrat\w*|republican\w*|gop|maga|congress|senat\w*|"
                r"elections?|voters?|vot(e|ing)|ice|immigra\w*|fascis\w*|president|biden|"
                r"harris|mamdani|newsom|vance|musk|doge|tariffs?|economy|inflation|"
                r"liberals?|leftists?|the left|right-wing|politic\w*|government|war|"
                r"iran|israel|gaza|ukraine|rent control|housing|zoning|tax\w*|wealth\w*|"
                r"billionaires?|stancil|bluesky|bsky|discourse|posters?|posting|"
                r"followers|quote.?posts?|twitter|atproto|moderation|mods)\b")
THEME_ORDER = ["schools", "ai_academy", "ai_coding", "model_minds", "model_watch",
               "research_methods", "tech_web", "politics_discourse", "other"]


def entry_text(e):
    parts = [e.get("post_text") or ""]
    for l in e["links"]:
        c = l.get("citoid") or {}
        parts.append(l.get("card_title") or "")
        parts.append(c.get("title") or "")
        parts.append(l.get("card_description") or "")
    return " ".join(parts)


def primary_theme(text):
    ai = bool(AI_RE.search(text))
    if SCHOOL_RE.search(text):
        return "schools"
    if ai and ACADEMIA_RE.search(text):
        return "ai_academy"
    if ai and CODE_RE.search(text):
        return "ai_coding"
    if ai and MINDS_RE.search(text):
        return "model_minds"
    if ai:
        return "model_watch"
    if ACADEMIA_RE.search(text):
        return "research_methods"
    if CODE_RE.search(text):
        return "tech_web"
    if POLITICS_RE.search(text):
        return "politics_discourse"
    return "other"


def main():
    data = load()
    handle = {}
    for e in sorted(data, key=lambda e: e["liked_at"]):
        handle[e["author_did"]] = e["author_handle"]
    handles_seen = defaultdict(set)
    for e in data:
        handles_seen[e["author_did"]].add(e["author_handle"])

    y = [e for e in data if local(e["liked_at"]).year == YEAR]
    pre = [e for e in data if local(e["liked_at"]).year < YEAR]
    first_liked_at = min(e["liked_at"] for e in data)
    last_liked_at = max(e["liked_at"] for e in y)

    S = {}
    n_posts = sum(len(uris(e)) for e in y)
    S["coverage"] = {
        "timezone": "America/Los_Angeles (profile location: Tacoma, WA)",
        "file_first_liked_at": first_liked_at,
        "last_like_in_data": last_liked_at,
        "entries_2026": len(y),
        "liked_posts_2026": n_posts,
        "multi_post_thread_entries": sum(1 for e in y if len(uris(e)) > 1),
        "entries_before_2026": len(pre),
        "liked_posts_before_2026": sum(len(uris(e)) for e in pre),
        "by_year_liked_posts": dict(sorted(Counter(local(e["liked_at"]).year for e in data
                                                   for _ in uris(e)).items())),
    }

    # ---------------- totals / time
    month = Counter(); day = Counter(); wd = Counter(); hr = Counter()
    for e in y:
        t = local(e["liked_at"]); w = len(uris(e))
        month[t.strftime("%Y-%m")] += w
        day[t.date().isoformat()] += w
        wd[t.strftime("%A")] += w
        hr[t.hour] += w
    days_active = len(day)
    first_day = datetime(YEAR, 1, 1).date()
    last_day = local(last_liked_at).date()
    span = (last_day - first_day).days + 1
    # streaks/gaps
    dates = sorted(datetime.fromisoformat(d).date() for d in day)
    best_streak = cur = 1; best_end = dates[0]
    for a, b in zip(dates, dates[1:]):
        cur = cur + 1 if (b - a).days == 1 else 1
        if cur > best_streak:
            best_streak, best_end = cur, b
    gaps = [((b - a).days - 1, a, b) for a, b in zip(dates, dates[1:])]
    gap = max(gaps)
    S["totals"] = {
        "liked_posts": n_posts,
        "per_month": dict(sorted(month.items())),
        "busiest_month": month.most_common(1)[0],
        "quietest_month": min(month.items(), key=lambda x: x[1]),
        "top_days": day.most_common(6),
        "days_with_likes": days_active, "days_in_window": span,
        "avg_per_active_day": round(n_posts / days_active, 2),
        "avg_per_calendar_day": round(n_posts / span, 2),
        "longest_streak_days": best_streak,
        "longest_streak_ended": best_end.isoformat(),
        "longest_gap_days": gap[0], "longest_gap_between": [gap[1].isoformat(), gap[2].isoformat()],
        "weekday": {k: wd[k] for k in ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday",
                                        "Saturday", "Sunday"]},
        "hour": {h: hr.get(h, 0) for h in range(24)},
        "peak_hour": hr.most_common(1)[0],
        "share_before_9am": round(sum(hr[h] for h in range(0, 9)) / n_posts, 3),
        "share_weekend": round((wd["Saturday"] + wd["Sunday"]) / n_posts, 3),
        "likes_midnight_to_4am": sum(hr[h] for h in range(0, 4)),
        "likes_with_links_entries": sum(1 for e in y if e["links"]),
        "likes_with_links_share": round(sum(1 for e in y if e["links"]) / len(y), 3),
        "likes_with_own_link": sum(1 for e in y if any(l["source"] in ("card", "facet")
                                                         for l in e["links"])),
    }

    # ---------------- accounts
    c26 = Counter(did_of(u) for e in y for u in uris(e))
    cpre = Counter(did_of(u) for e in pre for u in uris(e))
    call = c26 + cpre
    S["self_likes_2026"] = c26.get(SELF_DID, 0)
    S["accounts"] = {
        "distinct_accounts_2026": len(c26),
        "accounts_liked_once": sum(1 for v in c26.values() if v == 1),
        "share_from_top10": round(sum(v for _, v in c26.most_common(10)) / n_posts, 3),
        "new_accounts_2026": sum(1 for d in c26 if d not in cpre),
        "liked_posts_from_new_accounts": sum(v for d, v in c26.items() if d not in cpre),
        "top_2026": [{"handle": handle.get(d, d), "did": d, "likes_2026": v,
                      "likes_before_2026": cpre.get(d, 0),
                      "other_handles": sorted(handles_seen[d] - {handle.get(d)})}
                     for d, v in c26.most_common(15)],
        "top_all_time": [{"handle": handle.get(d, d), "likes": v, "likes_2026": c26.get(d, 0)}
                         for d, v in call.most_common(10)],
        "top_before_2026": [{"handle": handle.get(d, d), "likes": v, "likes_2026": c26.get(d, 0)}
                            for d, v in cpre.most_common(10)],
        "newcomers": [{"handle": handle.get(d, d), "likes_2026": v, "likes_before_2026": cpre.get(d, 0),
                       "other_handles": sorted(handles_seen[d] - {handle.get(d)})}
                      for d, v in sorted(c26.items(), key=lambda x: -x[1])
                      if cpre.get(d, 0) <= 2 and v >= 10],
        "biggest_fallers": [{"handle": handle.get(d, d), "likes_before_2026": v,
                             "likes_2026": c26.get(d, 0)}
                            for d, v in sorted(cpre.items(), key=lambda x: -(x[1] - 2 * c26.get(x[0], 0)))[:6]],
    }
    # per-author per-day max
    ad = Counter()
    for e in y:
        t = local(e["liked_at"]).date().isoformat()
        for u in uris(e):
            ad[(did_of(u), t)] += 1
    (d_, dd), n = ad.most_common(1)[0]
    S["max_one_author_one_day"] = {"handle": handle.get(d_, d_), "date": dd, "likes": n,
                                   "runners_up": [(handle.get(a, a), t, k) for (a, t), k in ad.most_common(5)[1:]]}

    # ---------------- domains / links
    dom = Counter(); types = Counter(); per_entry_type = Counter()
    link_entries = defaultdict(set); link_meta = {}
    arxiv_ids = set(); n_links = 0
    for e in y:
        seen = set(); etypes = set()
        for l in e["links"]:
            k = link_key(l["url"])
            if k in seen:
                continue
            seen.add(k); n_links += 1
            dom[norm_domain(l["url"])] += 1
            lt = link_type(l); types[lt] += 1; etypes.add(lt)
            if l["source"] != "thread":  # thread links = root author's other posts (sigs etc.)
                link_entries[k].add(e["post_uri"])
            link_meta.setdefault(k, (link_title(l), l["url"]))
            if k.startswith("arxiv:"):
                arxiv_ids.add(k)
        for t in etypes:
            per_entry_type[t] += 1
    recurring = sorted(((len(v), link_meta[k][0], link_meta[k][1]) for k, v in link_entries.items()
                        if len(v) >= 2), reverse=True)
    S["links"] = {
        "unique_links": n_links,
        "unique_domains": len(dom),
        "top_domains": dom.most_common(15),
        "arxiv_unique_papers": len(arxiv_ids),
        "links_from_thread_context": sum(1 for e in y for l in e["links"] if l["source"] == "thread"),
        "type_breakdown_links": dict(types.most_common()),
        "type_shares": {k: round(v / n_links, 3) for k, v in types.most_common()},
        "recurring_links": recurring[:20],
        "github_io_sites": Counter(urlparse(l["url"]).netloc for e in y for l in e["links"]
                                   if norm_domain(l["url"]) == "github.io").most_common(10),
        "substack_hosts": Counter(urlparse(l["url"]).netloc.removeprefix("www.") for e in y for l in e["links"]
                                  if norm_domain(l["url"]) == "substack.com").most_common(10),
    }
    # arXiv papers by title for listing
    S["links"]["arxiv_titles_sample"] = sorted(
        ((len(link_entries.get(k, ())), link_meta[k][0]) for k in arxiv_ids), reverse=True)[:12]

    # ---------------- themes
    prim = Counter(); prim_month = defaultdict(Counter); multi = Counter(); mmonth = Counter()
    examples = defaultdict(list)
    for e in y:
        txt = entry_text(e)
        m = local(e["liked_at"]).strftime("%Y-%m")
        p = primary_theme(txt)
        prim[p] += 1; prim_month[m][p] += 1; mmonth[m] += 1
        if AI_RE.search(txt):
            multi["ai_anywhere"] += 1
        if len(examples[p]) < 400:
            examples[p].append(e)
    S["themes"] = {
        "method": "regex keyword classifier over post_text + link titles/descriptions; "
                  "first matching theme in priority order wins (primary); 'any' is multi-label",
        "primary_counts_entries": dict(prim.most_common()),
        "primary_shares": {k: round(v / len(y), 3) for k, v in prim.most_common()},
        "any_match_shares": {k: round(v / len(y), 3) for k, v in multi.most_common()},
        "ai_by_month_share": {m: round(sum(1 for e in y if local(e["liked_at"]).strftime("%Y-%m") == m
                                           and AI_RE.search(entry_text(e))) / mmonth[m], 3)
                              for m in sorted(mmonth)},
        "ai_anywhere_share": round(sum(1 for e in y if AI_RE.search(entry_text(e))) / len(y), 3),
        "by_month_primary_share": {m: {k: round(v / mmonth[m], 3) for k, v in c.most_common()}
                                   for m, c in sorted(prim_month.items())},
    }
    # term counts
    terms = {"Claude": r"\bclaude\b", "ChatGPT/GPT/OpenAI": r"\b(chatgpt|gpt-?\d|openai)\b",
             "Gemini/Google AI": r"\bgemini\b", "Fable": r"\bfable\b", "Mythos": r"\bmythos\b",
             "Pangram": r"\bpangram\b", "pelican": r"\bpelicans?\b", "Erdős": r"erd[őo]s",
             "slop": r"\bslop", "vibe coding": r"vibe.?cod", "Claude Code": r"claude code",
             "Bluesky (meta)": r"\b(bluesky|bsky)\b", "data center": r"data ?cent(er|re)"}
    S["term_counts_entries"] = {k: sum(1 for e in y if re.search(p, e.get("post_text") or "", re.I))
                                for k, p in terms.items()}
    S["term_counts_by_month"] = {k: dict(sorted(Counter(local(e["liked_at"]).strftime("%m") for e in y
                                                        if re.search(p, e.get("post_text") or "", re.I)).items()))
                                 for k, p in terms.items()}

    # ---------------- fun facts
    single = [e for e in y if len(uris(e)) == 1 and e.get("post_date")]
    delays = []
    for e in single:
        try:
            pd = ts(e["post_date"])
        except ValueError:
            continue
        delays.append(((ts(e["liked_at"]) - pd).total_seconds(), e))
    delays.sort(key=lambda x: x[0])
    pos = [x for x in delays if x[0] >= 0]
    fast = pos[0]; slow = pos[-1]
    med = pos[len(pos) // 2][0]
    S["fun"] = {
        "fastest_like": {"seconds": round(fast[0], 1), "handle": fast[1]["author_handle"],
                         "text": fast[1]["post_text"][:200], "url": fast[1]["post_url"],
                         "next_fastest_seconds": [round(x[0], 1) for x in pos[1:5]]},
        "liked_within_60s": sum(1 for x in pos if x[0] <= 60),
        "liked_within_1h_share": round(sum(1 for x in pos if x[0] <= 3600) / len(pos), 3),
        "median_delay_hours": round(med / 3600, 2),
        "oldest_post_liked": {"post_date": slow[1]["post_date"], "liked_at": slow[1]["liked_at"],
                              "handle": slow[1]["author_handle"], "text": slow[1]["post_text"][:200],
                              "url": slow[1]["post_url"],
                              "days_old": round(slow[0] / 86400, 1)},
        "older_than_year": sum(1 for x in pos if x[0] > 365 * 86400),
        "negative_delay_entries": sum(1 for x in delays if x[0] < 0),
        "empty_text_entries": sum(1 for e in y if not (e.get("post_text") or "").strip()),
        "latest_night_likes": [(local(e["liked_at"]).strftime("%Y-%m-%d %H:%M"), e["author_handle"],
                                (e["post_text"] or "")[:120])
                               for e in y if 1 <= local(e["liked_at"]).hour < 4][:20],
        "longest_text_liked_chars_cap": 280,
        "question_posts": sum(1 for e in y if (e.get("post_text") or "").rstrip().endswith("?")),
    }
    # earliest like of the year
    first = min(y, key=lambda e: e["liked_at"])
    S["fun"]["first_like_of_year"] = {"at": local(first["liked_at"]).isoformat(),
                                      "handle": first["author_handle"], "text": first["post_text"][:200]}
    # busiest day contents
    bd = S["totals"]["top_days"][0][0]
    bde = [e for e in y if local(e["liked_at"]).date().isoformat() == bd]
    S["busiest_day_detail"] = {
        "date": bd,
        "authors": Counter(e["author_handle"] for e in bde).most_common(5),
        "themes": Counter(primary_theme(entry_text(e)) for e in bde).most_common(),
        "hours": dict(sorted(Counter(local(e["liked_at"]).hour for e in bde).items())),
    }

    OUT.write_text(json.dumps(S, indent=1, ensure_ascii=False, default=str))
    # write theme examples to a scratch file for reading
    ex_path = OUT.parent / ".theme_examples.txt"
    with ex_path.open("w") as f:
        for k, es in examples.items():
            f.write(f"##### {k} ({prim[k]})\n")
            for e in es[::max(1, len(es) // 30)][:30]:
                f.write(f"@{e['author_handle']}: {(e['post_text'] or '')[:170]!r}\n")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
