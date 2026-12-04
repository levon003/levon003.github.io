"""Assemble data/likes_findings.json from data/likes_stats.json plus hand-written
characterizations (written after reading samples of liked post_text: ~25 random posts
per month, every 2026 liked post from the top-5 and newcomer accounts, and ~30 posts per
keyword theme).

Example snippets are looked up in the data by (handle, substring) so every quote is real.

Run after analyze_likes.py:
  uv run --no-project --with pyyaml python scripts/build_likes_findings.py
"""
import json
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).parent))
from load_likes import load  # noqa: E402

DATA = Path(__file__).resolve().parent.parent / "data"
TZ = ZoneInfo("America/Los_Angeles")
S = json.loads((DATA / "likes_stats.json").read_text())

likes = [e for e in load()
         if datetime.fromisoformat(e["liked_at"]).astimezone(TZ).year == 2026]


def snippet(handle, needle, maxlen=170):
    for e in likes:
        t = (e.get("post_text") or "").replace("\n", " ")
        if e["author_handle"] == handle and needle in t:
            i = t.index(needle)
            s = t[i:i + maxlen]
            if i + maxlen < len(t):
                s = s.rsplit(" ", 1)[0] + "…"
            if i > 0:
                s = "…" + s
            return {"handle": "@" + handle, "text": s, "url": e["post_url"],
                    "liked": e["liked_at"][:10]}
    raise SystemExit(f"snippet not found: {handle!r} {needle!r}")


T = S["totals"]
A = S["accounts"]
L = S["links"]
TH = S["themes"]
F = S["fun"]
n = T["liked_posts"]
month_names = {f"2026-{i:02d}": m for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], 1)}


def pct(x):
    return round(100 * x)


top = A["top_2026"]
blurbs = {
    "davidcrespo.bsky.social": "Oxide engineer's evidence-first, pro-LLM takes: Claude Code tips, "
        "AI economics, and pushback on sloppy AI-skeptic stats (METR, Waymo, 'AI can't do X').",
    "gracekind.net": "Wry, often one-line posts on LLM weirdness: Claude's persona and "
        "misalignment research, model self-portraits, 'is Opus OK?', AI-discourse etiquette.",
    "simonwillison.net": "Hands-on first impressions of every new model and tool: open-weights "
        "releases, pelicans on bicycles, his Agentic Engineering Patterns guide.",
    "emollick.bsky.social": "Demos of what frontier models can suddenly do (Fable-built games, "
        "Opus 5.5 fiction) plus research on AI at work and in college.",
    "tedunderwood.com": "A humanist's measured AI optimism: Claude Code as 'stone soup', "
        "slop vs. good papers, Pangram, and why style still counts.",
}
top10 = []
for i, a in enumerate(top[:10], 1):
    row = {"rank": i, "handle": a["handle"], "likes_2026": a["likes_2026"],
           "likes_before_2026": a["likes_before_2026"]}
    if a["other_handles"]:
        row["formerly"] = a["other_handles"]
    if a["handle"] in blurbs:
        row["what_you_like"] = blurbs[a["handle"]]
    top10.append(row)

hour = T["hour"]
findings = {
    "meta": {
        "subject": "zwlevonian.bsky.social likes, calendar year 2026",
        "generated": "2026-12-03",
        "source": "_data/bsky_likes.yml (scraped daily by src/bsky_link_history/scrape_likes.py)",
        "scripts": ["src/bsky_wrapped/scripts/analyze_likes.py",
                    "src/bsky_wrapped/scripts/build_likes_findings.py"],
        "raw_stats": "src/bsky_wrapped/data/likes_stats.json",
        "window": f"2026-01-01 to {S['coverage']['last_like_in_data'][:10]} (data ends there; "
                  "December not yet included)",
        "timezone": "US Pacific (America/Los_Angeles). Bluesky profile says 'Tacoma, WA', so "
                    "Pacific was used instead of Central. Travel days will skew hours.",
        "caveats": [
            "The file holds ALL likes, not just link posts: scrape_likes.py writes every liked "
            "post; ones without links have links: []. So counts here are total likes.",
            "Likes of several posts in the same thread are merged into one entry "
            "(all_post_uris). Counts use liked posts (2,354), not entries (2,320). A merged "
            "entry keeps only the newest liked_at, so 32 multi-post entries are timed by their "
            "last like.",
            "post_text is truncated to 280 characters by the scraper; quote-post and image "
            "content is not included, so themes are read from text plus link titles.",
            "History in the file begins 2024-11-11, so 'before 2026' means about 14 months "
            "(Nov 2024 to Dec 2025), not all time.",
            "Theme shares come from a keyword classifier (hierarchical, one theme per like) "
            "calibrated by reading samples; treat them as rough (about ±5 points). About a third "
            "of likes are jokes, life posts or short replies that fit no theme.",
            "Accounts are keyed by DID, so handle changes don't split counts "
            "(e.g. eriskii.net was isolyth.dev until October).",
            "_data/bsky_links_summary.yml counts only link-bearing likes, so its account "
            "ranking differs from the ranking here.",
        ],
    },
    "totals": {
        "likes_2026": n,
        "pace": f"{T['avg_per_calendar_day']} likes per day. 2025 had "
                f"{S['coverage']['by_year_liked_posts']['2025']} likes in the full year; 2026 is on "
                f"pace for about {round(n / T['days_in_window'] * 365):,}.",
        "per_month": {month_names[m]: v for m, v in T["per_month"].items()},
        "busiest_month": {"month": "October", "likes": T["busiest_month"][1]},
        "quietest_month": {"month": "May", "likes": T["quietest_month"][1]},
        "busiest_day": {
            "date": "2026-08-05", "weekday": "Wednesday", "likes": T["top_days"][0][1],
            "what_was_going_on": "No single news event, just a varied day in two bursts (6 likes "
                "at 9am, 6 at 4pm): Matt Barnum's new data on a 'lost generation' of teachers "
                "leaving the classroom, plus his Chalkbeat debate with Mike Petrilli over who "
                "should go to college; AI-coding takes (pfrazee's scope/speed/correctness "
                "'pick two' triangle, a post on Claude Code running small ML experiments, Rust "
                "adopting an LLM policy); Julia Rohrer on why odds ratios are odd; the Pudding's "
                "lawn-mowing dataviz; Will Stancil's 'boots theory' thread.",
        },
        "runner_up_days": [
            {"date": "2026-02-04", "likes": 18, "note": "Hank and John Green turning Complexly "
             "into a nonprofit, the CIA ending the World Factbook, the 'Are LLMs Smarter Than "
             "Chimpanzees?' preprint (liked twice, via @nsaphra and @markriedl), 'Ten simple "
             "rules for teaching data science'."},
            {"date": "2026-10-18", "likes": 17},
            {"date": "2026-04-18", "likes": 17},
        ],
        "consistency": {
            "days_with_a_like": T["days_with_likes"], "days_in_window": T["days_in_window"],
            "longest_streak_days": T["longest_streak_days"],
            "streak_ended": T["longest_streak_ended"],
            "note": "Liked something on 333 of 336 days; the longest streak ran 151 days "
                    "(Jan 27 to Jun 26). No gap lasted longer than one day.",
        },
        "weekday": T["weekday"],
        "weekday_note": "Very even. Friday (362) and Wednesday (358) lead, Sunday (300) trails; "
                        f"weekends are {pct(T['share_weekend'])}% of likes, close to the 29% "
                        "an even spread would give.",
        "hour_pacific": hour,
        "hour_note": f"Morning scroller: 7am is the peak hour ({hour['7']} likes, "
                     f"{pct(hour['7'] / n)}% of the year) and {pct(T['share_before_9am'])}% of "
                     "likes land before 9am. Second, smaller bump at 10pm (123).",
        "likes_with_links": {
            "entries_with_any_link": T["likes_with_links_entries"],
            "share": T["likes_with_links_share"],
            "entries_where_liked_post_itself_has_link": T["likes_with_own_link"],
            "note": "55% of liked threads carry a link, counting links the root author posted "
                    "elsewhere in the thread; 955 (42%) liked posts link out themselves.",
        },
        "distinct_accounts": A["distinct_accounts_2026"],
        "accounts_liked_exactly_once": A["accounts_liked_once"],
        "accounts_new_in_2026": A["new_accounts_2026"],
        "top10_share": A["share_from_top10"],
        "breadth_note": "943 different accounts got a like; 664 of them just once. 676 accounts "
                        "(71%) were liked for the first time in 2026. The top 10 accounts get "
                        "only 17% of likes.",
    },
    "top_accounts": {
        "top10_2026": top10,
        "biggest_newcomers": [
            {"handle": "colin-fraser.net", "likes_2026": 28, "likes_before_2026": 1,
             "what_you_like": "Data scientist's sardonic, empirical LLM posts: 'Boosters and "
                              "Haters... are both wrong', arithmetic and jailbreak tests, qualia "
                              "jokes. Went from 1 prior like to #8 for the year."},
            {"handle": "eriskii.net", "formerly": "isolyth.dev", "likes_2026": 28,
             "likes_before_2026": 0,
             "what_you_like": "Excited same-day coverage of model releases, especially open "
                              "weights (MiniMax, Kimi, Gemma, Mercury diffusion), plus Claude "
                              "jokes. Zero likes before Feb 12; tied for #8."},
        ],
        "other_newcomers": [{"handle": x["handle"], "likes_2026": x["likes_2026"],
                             "likes_before_2026": x["likes_before_2026"]}
                            for x in A["newcomers"][2:]],
        "vs_all_time": {
            "all_time_top10": A["top_all_time"],
            "before_2026_top10": A["top_before_2026"],
            "note": "Only 4 of 2026's top 10 were in the pre-2026 top 10 (Will Stancil, Ted "
                    "Underwood, Eugene Vinitsky, Simon Willison). Will Stancil is still #1 "
                    "all time (139) but fell to #6 this year (38, down from 101). David "
                    "Crespo jumped to #1: 68 of his 94 all-time likes came in 2026. The feed "
                    "shifted from politics and discourse posters to AI-practitioner posters.",
            "biggest_fallers": [
                {"handle": "swiftonsecurity.com", "before_2026": 30, "in_2026": 2},
                {"handle": "carlbergstrom.com", "before_2026": 17, "in_2026": 0},
                {"handle": "lastpositivist.bsky.social", "before_2026": 45, "in_2026": 11},
                {"handle": "opinionhaver.bsky.social", "before_2026": 56, "in_2026": 18},
            ],
        },
    },
    "domains": {
        "unique_links": L["unique_links"],
        "unique_domains": L["unique_domains"],
        "normalization": "www stripped; *.substack.com -> substack.com (custom-domain Substacks "
                         "not detected); *.github.io grouped; youtu.be -> youtube.com; "
                         "xcancel/twitter -> x.com; gist.github.com -> github.com; "
                         "*.wordpress.com grouped.",
        "top10": [{"domain": d, "links": c} for d, c in L["top_domains"][:10]],
        "domain_notes": {
            "substack.com": "24 of the 97 are generic open.substack.com share links; the rest "
                            "are spread over dozens of newsletters (mikecaulfield is the most "
                            "repeated, at 4).",
            "github.io": "34 links across many personal and lab sites; only bambamramfan.github.io "
                         "(The AI Compass quiz) shows up 3 times.",
            "simonwillison.net": "The only single person's blog in the top 10 (36 links).",
        },
        "arxiv_papers": L["arxiv_unique_papers"],
        "arxiv_note": "60 distinct arXiv papers (61 arxiv.org links). Only one was liked twice: "
                      "'Are LLMs Smarter Than Chimpanzees? An Evaluation on Perspective Taking "
                      "and Knowledge State Estimation'.",
        "notable_links": [
            {"title": "A recent experience with ChatGPT 5.5 Pro (Tim Gowers)", "liked_posts": 3,
             "url": "https://gowers.wordpress.com/2026/05/08/a-recent-experience-with-chatgpt-5-5-pro/"},
            {"title": "The Persona Selection Model: Why AI Assistants might Behave like Humans "
                      "(Anthropic)", "liked_posts": 2},
            {"title": "The assistant axis: situating and stabilizing the character of large "
                      "language models (Anthropic)", "liked_posts": 2},
            {"title": "Yes, you should panic about AI (Rutger Bregman)", "liked_posts": 2},
            {"title": "We Still Don't Know if Robotaxis Are Safer Than Human Drivers (Bloomberg)",
             "liked_posts": 2},
            {"title": "The Dot and the Swarm (Ethan Mollick, One Useful Thing)", "liked_posts": 2},
            {"title": "rmcelreath/stat_rethinking_2026 (GitHub)", "liked_posts": 2},
            {"title": "Are LLMs Smarter Than Chimpanzees? (arXiv)", "liked_posts": 2},
        ],
        "notable_links_note": "Repeat links are rare: almost every link was liked only once. "
                              "Counts are distinct liked posts that link the URL directly "
                              "(thread-context links excluded).",
        "type_breakdown": L["type_breakdown_links"],
        "type_shares": L["type_shares"],
        "type_method": "Domain rules first (arXiv/DOI/OSF/journals -> papers; GitHub/Hugging Face "
                       "-> code; YouTube -> video), then Citoid item_type (blogPost, "
                       "newspaperArticle, preprint, ...), then known news/blog domains. "
                       "'Other web pages' is mostly Citoid 'webpage': company pages, tools, "
                       "Wikipedia, docs.",
        "type_headline": "Blog posts (444) outnumber papers (218) 2:1, and papers outnumber news "
                         "(135). About 1 in 7 links is a paper.",
    },
    "themes": {
        "method": TH["method"] + ". Theme names and descriptions come from reading about 275 "
                  "random liked posts (25 per month) and about 30 classified examples per theme.",
        "ai_share": f"{pct(TH['ai_anywhere_share'])}% of liked posts mention AI/LLMs somewhere "
                    "(text or link title). By month this ranged from 29% (Aug) to 50% (Jun).",
        "ai_by_month": TH["ai_by_month_share"],
        "list": [
            {"name": "Model Watch", "key": "model_watch",
             "share_pct": pct(TH["primary_shares"]["model_watch"]),
             "description": "New model drops, benchmarks and AI-industry drama: Fable/Mythos, "
                            "open-weights releases, the OpenAI–Hugging Face hack, data centers.",
             "examples": [snippet("simonwillison.net", "The new Qwen3.6-27B just gave me"),
                          snippet("emollick.bsky.social", "Well, this situation is confusing.")]},
            {"name": "AI vs. the Academy", "key": "ai_academy",
             "share_pct": pct(TH["primary_shares"]["ai_academy"]),
             "description": "What capable AI means for research, math, peer review and writing: "
                            "AI-solved Erdős problems, slop papers, Pangram and AI-written "
                            "prizewinners.",
             "examples": [snippet("tedunderwood.com", "Slop papers can be filtered."),
                          snippet("littmath.bsky.social", "I've written an essay on how")]},
            {"name": "Agents & Code", "key": "ai_coding+tech_web",
             "share_pct": pct(TH["primary_shares"]["ai_coding"] + TH["primary_shares"]["tech_web"]),
             "description": "Coding agents changing software work (Claude Code, harnesses, code "
                            "review, 'cognitive debt'), plus plain web and dev craft.",
             "examples": [snippet("tedunderwood.com", "Claude Code is the stone in Stone Soup"),
                          snippet("gracekind.net", "Writing code was never the bottleneck")]},
            {"name": "Show Me the Evidence", "key": "research_methods",
             "share_pct": pct(TH["primary_shares"]["research_methods"]),
             "description": "Stats and methods nerdery and new social-science papers: odds "
                            "ratios, replication, survey validity, research sleuthing.",
             "examples": [snippet("dingdingpeng.the100.ci", "Odds ratios are"),
                          snippet("georgiatomova.bsky.social", "I've never seen a research question")]},
            {"name": "Politics & Posting", "key": "politics_discourse",
             "share_pct": pct(TH["primary_shares"]["politics_discourse"]),
             "description": "US politics, public opinion, and Bluesky talking about Bluesky.",
             "examples": [snippet("whstancil.bsky.social", "HUGE components of public opinion"),
                          snippet("colincarlson.bsky.social", "Bluesky is sort of a dark forest")]},
            {"name": "School Days", "key": "schools",
             "share_pct": pct(TH["primary_shares"]["schools"]),
             "description": "Education research and reporting: teacher attrition, test scores, "
                            "tutoring RCTs, and AI in the classroom.",
             "examples": [snippet("mattbarnum.bsky.social", "sustained rise in teachers leaving"),
                          snippet("markriedl.bsky.social", "rising project grades but falling exam")]},
            {"name": "Is Claude OK?", "key": "model_minds",
             "share_pct": pct(TH["primary_shares"]["model_minds"]),
             "description": "Model psychology: personas, misalignment, eval awareness, "
                            "consciousness jokes. Small by keyword count (it overlaps Model "
                            "Watch) but the specialty of #2 account Grace Kind.",
             "examples": [snippet("gracekind.net", "Claude self-portraits!"),
                          snippet("colin-fraser.net", "Everyone keeps asking me if the models have qualia")]},
        ],
        "residual": {"name": "Shitposts & Small Joys", "key": "other",
                     "share_pct": pct(TH["primary_shares"]["other"]),
                     "description": "Jokes, life updates, culture, one-word replies and "
                                    "image-only posts (78 had no text at all).",
                     "examples": [snippet("moultano.bsky.social", "skeleton axolotl"),
                                  snippet("jonbois.bsky.social", "i failed a captcha")]},
        "by_month_primary_share": TH["by_month_primary_share"],
        "shifts": [
            "January: politics peaked (13% of likes vs. 3–9% later in the year) alongside the "
            "Claude Code buzz.",
            "February: Agents & Code peaked (15%). 'Claude Code' appears in 9 liked posts that "
            "month, more than any other (Opus 4.6 launch, the OpenClaw 'AI agent hit piece' saga).",
            "May: School Days peaked (10%, about double its usual share).",
            "June: Model Watch spiked to 24% and AI was in half of all likes: the Claude Fable 5 / "
            "Mythos launch and the US directive suspending access. 'Fable' shows up only from June on.",
            "August: the least-AI month (29% of likes); Shitposts & Small Joys hit 44%.",
            "October: busiest month (282 likes); Show Me the Evidence was the top theme (14%).",
            "November: AI vs. the Academy peaked (17%). All 6 liked posts naming Pangram (the "
            "AI-text detector fight) are from November.",
        ],
        "term_counts_in_liked_post_text": S["term_counts_entries"],
        "term_note": "'Claude' appears in 91 liked posts, almost twice ChatGPT/GPT/OpenAI (49) "
                     "and 7x Gemini (12).",
    },
    "fun_facts": [
        {"fact": "Fastest like: 18 seconds after posting.",
         "detail": "@stephenjwild.bsky.social's 'I did not know this.' got a like 18.3 seconds "
                   "after it went up. Only 4 posts all year were liked within a minute; the "
                   "median like came 4.1 hours after posting."},
        {"fact": "Oldest post liked: 526 days old.",
         "detail": "On Jan 21, 2026 you liked @jcsalterego.bsky.social's Aug 13, 2024 post "
                   "'this is great for bluesky but how do i turn off UK localization'. Only 3 "
                   "liked posts were over a year old."},
        {"fact": "First like of 2026: 1:39am on New Year's Day.",
         "detail": "Washington Emergency Management (@emd.wa.gov): 'the Space Needle has not "
                   "disappeared. It really is still there. Happy New Year!'"},
        {"fact": "Never more than 3 likes for one person in one day.",
         "detail": "Even for David Crespo, the top account, the most in a day was 3 (Nov 22). "
                   "Likes go wide, not deep: 664 of 943 accounts got exactly one."},
        {"fact": "Up at 3am more than 1 or 2am.",
         "detail": "17 likes came in the 3am Pacific hour vs. 4 total at 1–2am. Many are probably "
                   "early mornings while traveling (e.g. three on Oct 9, around AIME-Con in "
                   "Pittsburgh), not insomnia."},
        {"fact": "Claude beat ChatGPT 91 to 49.",
         "detail": "Among liked posts, 91 mention Claude and 49 mention ChatGPT/GPT/OpenAI; "
                   "Gemini gets 12. 'Slop' appears in 28."},
        {"fact": "151-day like streak.",
         "detail": "Jan 27 to Jun 26 without missing a day; 333 of 336 days had a like."},
        {"fact": "Simon Willison's pelicans got 6 likes.",
         "detail": "Six liked posts mention pelicans, mostly Simon's 'pelican riding a "
                   "bicycle' model test."},
    ],
}

out = DATA / "likes_findings.json"
out.write_text(json.dumps(findings, indent=2, ensure_ascii=False))
print(f"wrote {out}")
