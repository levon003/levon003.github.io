"""Render the 2026 Bluesky Wrapped carousel (1080x1350 PNGs) with Playwright.

Usage (from this directory):
    uv run --no-project --with playwright python render.py

Builds one HTML file per slide in render/build/ (sharing style.css), then
screenshots each into ../slides/NN-name.png. Numbers are read from the
findings JSON in ../data wherever possible; the prose around them is
hand-written. Re-runnable: build/ and slides/ are overwritten each run.
"""

import html
import json
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data"
BUILD = HERE / "build"
OUT = HERE.parent / "slides"
ASSETS = HERE / "assets"

W, H = 1080, 1350
HANDLE = "@zwlevonian.bsky.social"

posts = json.loads((DATA / "posts_findings.json").read_text())
likes = json.loads((DATA / "likes_findings.json").read_text())
profile = json.loads((DATA / "profile.json").read_text())

PT = posts["totals"]
LT = likes["totals"]


def esc(s: str) -> str:
    return html.escape(s, quote=False)


def n(x) -> str:
    return f"{x:,}"


def ensure_avatar() -> str:
    p = ASSETS / "avatar.webp"
    if not p.exists():
        ASSETS.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(profile["avatar"], p)
    return "../assets/avatar.webp"


AVATAR = ensure_avatar()

# --- tiny inline icons -------------------------------------------------------
HEART = ('<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-10-9.2C.3 8.4 2.3 4 6.4 4c2.3 0 '
         '3.9 1.3 5.6 3.3C13.7 5.3 15.3 4 17.6 4 21.7 4 23.7 8.4 22 11.8 19.5 16.4 12 21 12 21z"/></svg>')
REPOST = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" '
          'stroke-linejoin="round"><path d="M4 9V7a2 2 0 0 1 2-2h12l-3-3M20 15v2a2 2 0 0 1-2 2H6l3 3"/></svg>')
REPLY = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round">'
         '<path d="M4 5h16v11H9l-5 4z"/></svg>')

MONTH_ABBR = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"]


def footer(i: int, total: int) -> str:
    return (f'<div class="footer"><span>2026 Bluesky Wrapped · {HANDLE}</span>'
            f'<span class="num">{i:02d} / {total:02d}</span></div>')


# --- slides ------------------------------------------------------------------
slides = []  # (name, theme, inner_html)


def add(name, theme, body):
    slides.append((name, theme, body))


# 01 cover
add("cover", "t-sky", f"""
<div class="blob" style="width:900px;height:900px;right:-380px;top:-300px;background:var(--sky-deep)"></div>
<div class="blob" style="width:460px;height:460px;right:-200px;bottom:-230px;background:var(--butter)"></div>
<div class="blob" style="width:150px;height:150px;right:110px;bottom:380px;background:var(--coral)"></div>
<img class="cover-avatar" src="{AVATAR}">
<div class="kicker" style="margin-top:44px">{HANDLE}</div>
<div class="mega cover-year">2026</div>
<div class="cover-line">Your year on<br>Bluesky, wrapped.</div>
<div class="sub" style="margin-top:30px;font-weight:600">{n(PT['posts_total_authored'])} posts. {n(LT['likes_2026'])} likes.<br>One very specific feed.</div>
<div style="flex:1"></div>
<div class="note" style="font-weight:700;opacity:1">Wrapped by Claude Opus 5.5</div>
""")

# 02 numbers
streak = LT["consistency"]
add("numbers", "t-ink", f"""
<div class="blob" style="width:420px;height:420px;right:-170px;top:-150px;background:var(--sky)"></div>
<div class="kicker" style="color:var(--butter)">The year in numbers</div>
<div class="title">You showed up.<br>Almost every day.</div>
<div class="grid2">
  <div class="stat"><div class="mega" style="color:var(--butter)">{PT['posts_total_authored']}</div>
    <div class="label">posts</div><div class="detail">{PT['top_level_posts']} new posts,<br>{PT['replies']} replies</div></div>
  <div class="stat"><div class="mega" style="color:var(--sky)">{n(LT['likes_2026'])}</div>
    <div class="label">likes given</div><div class="detail">about 7 a day,<br>across {n(LT['distinct_accounts'])} accounts</div></div>
  <div class="stat"><div class="mega" style="color:var(--mint)">{PT['likes_received']}</div>
    <div class="label">likes received</div><div class="detail">plus {PT['reposts_received']} reposts<br>and {PT['quotes_received']} quotes</div></div>
  <div class="stat"><div class="mega" style="color:var(--coral)">{streak['longest_streak_days']}</div>
    <div class="label">day like streak</div><div class="detail">Jan 27 to Jun 26,<br>not one day off</div></div>
</div>
<div style="flex:1"></div>
<div class="sub" style="font-weight:700">You liked something on {streak['days_with_a_like']} of {streak['days_in_window']} days.</div>
""")

# 03 best post
best = posts["top_posts"][0]
add("best-post", "t-coral", f"""
<div class="blob" style="width:600px;height:600px;left:-260px;top:-260px;background:var(--butter)"></div>
<div class="kicker">Your #1 post of 2026</div>
<div class="title" style="font-size:72px">Zero words.<br>Biggest hit.</div>
<div class="card" style="margin-top:44px">
  <div class="card-head"><img src="{AVATAR}"><div>
    <div class="name">{esc(profile['displayName'])}</div>
    <div class="meta">{HANDLE} · Jun 13</div></div></div>
  <div class="card-empty">(no text, just a quote and a screenshot)</div>
  <div class="quote-box">
    <div class="who">Quoting @davekarpf.bsky.social</div>
    <div class="q">“Software ate the world, and then finance ate the software industry, and now here we are.”</div>
  </div>
  <div class="shot">
    <div class="lbl">Your screenshot</div>
    <div class="q">“Look toward the scarcity, not the abundance.”</div>
  </div>
  <div class="counts">
    <span style="color:#e8364f">{HEART}{best['likes']}</span>
    <span style="color:#11a36b">{REPOST}{best['reposts']}</span>
    <span style="color:var(--ink-2)">{REPLY}{best['replies']}</span>
  </div>
</div>
<div style="flex:1"></div>
<div class="sub" style="font-weight:700">{best['reposts']} reposts, your most all year.</div>
""")

# 04 runners-up
tp = posts["top_posts"]


def ru(rank, date, what, p, extra=""):
    return f"""<div class="ru"><div class="rank">#{rank}</div><div class="body">
      <div class="what">{what}</div>
      <div class="row"><span class="d">{date}</span>
        <span class="c" style="color:#e8364f">{HEART}{p['likes']}</span>
        <span class="c" style="color:#11a36b">{REPOST}{p['reposts']}</span>{extra}</div></div></div>"""


add("runners-up", "t-cream", f"""
<div class="blob" style="width:380px;height:380px;right:-150px;top:-140px;background:var(--sky)"></div>
<div class="kicker" style="color:var(--sky-deep)">The runners-up</div>
<div class="title" style="font-size:70px">Wikipedia, agents,<br>and a city game.</div>
<div style="margin-top:34px">
{ru(2, "Jan 10", 'Flagging <span class="handle">@tilmanbayer.bsky.social</span>’s “AI finds errors in 90% of October’s Featured Articles”', tp[1])}
{ru(3, "Oct 30", '“Unfortunately, addictive for me in the same way Civilization is.” On <span class="handle">@andymasley.bsky.social</span>’s vibecoded city game', tp[2], '<span class="pill" style="background:var(--butter)">Most likes all year</span>')}
{ru(4, "Jan 15", '“I like the idea of more CS pedagogy focused on understanding real-world complex codebases.”', tp[3])}
{ru(5, "Jan 9", 'Your blog roundup of <span class="handle">@dollspace.gay</span>’s Verification-Driven Development', tp[4])}
</div>
<div style="flex:1"></div>
<div class="note">Your top 5 earned 44% of your likes.</div>
""")

# 05 what you posted
themes = posts["themes"]
order = sorted(themes, key=lambda t: -t["count"])
maxc = max(t["count"] for t in themes)
rows = []
for t in order:
    hot = t["name"] == "Agentic Tinkerer"
    rows.append(f"""<div class="bar-row compact"><div class="top"><span>{esc(t['name'])}</span>
      <span class="v" style="color:{'var(--butter)' if hot else 'var(--white)'}">{t['count']} <span style="font-family:var(--sans);font-size:26px;font-weight:700;opacity:.7">POSTS · {t['likes_total']} ♥</span></span></div>
      <div class="track" style="background:rgba(255,255,255,0.12)"><div class="fill" style="width:{t['count']/maxc*100:.1f}%;background:{'var(--butter)' if hot else 'var(--mint)'}"></div></div></div>""")
ppm = PT["posts_per_month"]
months = sorted(ppm)
maxm = max(ppm.values())
cols = []
for i, m in enumerate(months):
    v = ppm[m]
    hot = m == "2026-10"
    cols.append(f"""<div class="m"><div class="val" style="opacity:{1 if hot else 0.7}">{v}</div>
      <div class="col" style="height:{max(6, v/maxm*110):.0f}px;background:{'var(--coral)' if hot else 'var(--sky)'}"></div>
      <div class="lab">{MONTH_ABBR[i]}</div></div>""")
add("what-you-posted", "t-ink", f"""
<div class="kicker" style="color:var(--mint)">What you posted about</div>
<div class="title" style="font-size:66px">Tinkering got the love.</div>
<div class="sub" style="margin-top:14px;opacity:.85;font-size:28px">Agentic Tinkerer: 15 posts, 147 likes.<br>AIME-Con live-posts: 13 posts, 10 likes. Worth it anyway.</div>
<div class="bars" style="margin-top:30px;gap:16px">{''.join(rows)}</div>
<div style="flex:1"></div>
<div style="font-size:28px;font-weight:800;margin-bottom:8px">Posts per month: <span style="color:var(--coral)">31 in October</span>, the #AIMECon2026 spike</div>
<div class="months">{''.join(cols)}</div>
""")

# 06 top accounts
SHORT = {
    "davidcrespo.bsky.social": "Evidence-first, pro-LLM takes and Claude Code tips",
    "gracekind.net": "Wry one-liners on LLM weirdness. Is Opus OK?",
    "simonwillison.net": "First looks at every new model. Pelicans on bicycles.",
    "emollick.bsky.social": "What frontier models can suddenly do",
    "tedunderwood.com": "A humanist’s measured AI optimism",
}
accts = []
for a in likes["top_accounts"]["top10_2026"][:5]:
    accts.append(f"""<div class="acct"><div class="rank">{a['rank']}</div><div class="body">
      <div class="h">@{a['handle']}</div><div class="why">{SHORT[a['handle']]}</div></div>
      <div class="n">{a['likes_2026']}<small>likes</small></div></div>""")
add("top-accounts", "t-butter", f"""
<div class="blob" style="width:440px;height:440px;right:-180px;top:-170px;background:var(--coral)"></div>
<div class="kicker">Your top 5</div>
<div class="title" style="font-size:70px">The accounts<br>you liked most</div>
<div style="margin-top:30px">{''.join(accts)}</div>
<div style="flex:1"></div>
<div class="sub" style="font-weight:700;font-size:30px">You spread it around: {n(LT['distinct_accounts'])} accounts got a like, {LT['accounts_liked_exactly_once']} of them exactly one.</div>
""")

# 07 newcomers
bn = likes["top_accounts"]["biggest_newcomers"]
others = likes["top_accounts"]["other_newcomers"]
zero_before = [o for o in others if o["likes_before_2026"] == 0]
add("newcomers", "t-sky", f"""
<div class="blob" style="width:440px;height:440px;right:-200px;top:-200px;background:var(--sky-deep)"></div>
<div class="kicker">Breakout accounts</div>
<div class="title" style="font-size:70px">Hardly liked before.<br>Top 10 now.</div>
<div style="margin-top:44px">
  <div class="nc"><div class="h">@{bn[0]['handle']}</div>
    <div class="jump">{bn[0]['likes_before_2026']} <span class="arrow">→</span> {bn[0]['likes_2026']}</div>
    <div class="why">Sardonic, empirical LLM posts: arithmetic tests, jailbreaks, qualia jokes.</div></div>
  <div class="nc"><div class="h">@{bn[1]['handle']} <small>formerly isolyth.dev</small></div>
    <div class="jump">{bn[1]['likes_before_2026']} <span class="arrow">→</span> {bn[1]['likes_2026']}</div>
    <div class="why">Same-day coverage of model releases, especially open weights.</div></div>
</div>
<div class="sub" style="margin-top:40px;font-weight:600;font-size:28px">Also new to you, from zero: {', '.join(f'<b>@{o["handle"]}</b> ({o["likes_2026"]})' for o in zero_before)}.</div>
<div style="flex:1"></div>
<div class="note" style="opacity:.9">Likes before 2026 count from Nov 2024, when your like history starts.</div>
""")

# 08 what you liked (themes)
lthemes = likes["themes"]["list"]
resid = likes["themes"]["residual"]
GLOSS = {
    "model_watch": "Model drops, benchmarks, AI-industry drama",
    "ai_coding+tech_web": "Coding agents, harnesses, dev craft",
    "ai_academy": "AI meets research, math, peer review",
    "research_methods": "Stats nerdery, replication, sleuthing",
    "politics_discourse": "US politics and Bluesky on Bluesky",
    "schools": "Teachers, test scores, tutoring RCTs",
    "model_minds": "Personas, misalignment, consciousness jokes",
}
items = [("Jokes &amp; Small Joys", resid["share_pct"], "Life posts, culture, one-word replies", True)]
items += [(esc(t["name"]), t["share_pct"], GLOSS[t["key"]], False)
          for t in sorted(lthemes, key=lambda t: -t["share_pct"])]
maxs = max(i[1] for i in items)
brs = []
for name, pct, gloss, is_res in items:
    color = "var(--coral)" if is_res else "var(--sky-deep)"
    brs.append(f"""<div class="bar-row compact"><div class="top"><span>{name}<span class="g">{gloss}</span></span><span class="v" style="color:{color}">{pct}%</span></div>
      <div class="track" style="background:rgba(11,26,58,0.08)"><div class="fill" style="width:{pct/maxs*100:.1f}%;background:{color}"></div></div></div>""")
add("what-you-liked", "t-cream", f"""
<div class="kicker" style="color:var(--sky-deep)">What you liked</div>
<div class="title" style="font-size:68px">A third jokes.<br>The rest? Mostly AI.</div>
<div class="bars" style="margin-top:40px;gap:20px">{''.join(brs)}</div>
<div style="flex:1"></div>
<div class="note">Share of liked posts by main theme. Rough keyword sort, give or take ~5 points.</div>
""")

# 09 shifts over the year
pm = LT["per_month"]
ai = likes["themes"]["ai_by_month"]
mkeys = list(pm.keys())
maxl = max(pm.values())
HOT = {"Feb", "Jun", "Aug", "Oct", "Nov"}
cols = []
for i, mk in enumerate(mkeys):
    total = pm[mk]
    share = ai[f"2026-{i+1:02d}"]
    h = total / maxl * 280
    cols.append(f"""<div class="m"><div class="val" style="color:var(--sky)">{round(share*100)}%</div>
      <div class="col" style="height:{h:.0f}px;background:rgba(255,255,255,0.16);display:flex;flex-direction:column;justify-content:flex-end;overflow:hidden">
        <div style="height:{share*100:.1f}%;background:var(--sky)"></div></div>
      <div class="lab" style="color:{'var(--butter)' if mk in HOT else 'rgba(255,255,255,.7)'}">{mk[0]}</div></div>""")
CALL = [
    ("FEB", "Agents &amp; Code peaks: 15% of your likes."),
    ("JUN", "Model Watch hits 24%: the Fable 5 launch."),
    ("AUG", "Least-AI month. Jokes &amp; small joys: 44%."),
    ("OCT", "Busiest month: 282 likes."),
    ("NOV", "AI vs. the Academy peaks: 17%."),
]
calls = "".join(f"""<div style="display:flex;gap:22px;align-items:baseline;margin-top:16px">
  <span class="pill" style="background:var(--butter);color:var(--ink);flex:none;width:96px;text-align:center">{m}</span>
  <span style="font-size:27px;font-weight:600;line-height:1.3">{t}</span></div>""" for m, t in CALL)
add("year-in-likes", "t-ink", f"""
<div class="kicker" style="color:var(--butter)">Your likes, month by month</div>
<div class="title" style="font-size:64px">The AI dial moved<br>all year.</div>
<div style="display:flex;gap:26px;margin-top:22px;font-size:26px;font-weight:700;opacity:.85">
  <span><span style="display:inline-block;width:20px;height:20px;border-radius:5px;background:var(--sky);vertical-align:-3px"></span> mentions AI</span>
  <span><span style="display:inline-block;width:20px;height:20px;border-radius:5px;background:rgba(255,255,255,.16);vertical-align:-3px"></span> everything else</span>
  <span style="opacity:.7">bar height = likes that month</span></div>
<div class="months" style="margin-top:26px">{''.join(cols)}</div>
<div style="margin-top:22px">{calls}</div>
<div style="flex:1"></div>
<div class="note">Jan 1 through Dec 2.</div>
""")

# 10 reading diet
dom = likes["domains"]
top5 = dom["top10"][:5]
maxd = top5[0]["links"]
DGL = {
    "substack.com": "dozens of newsletters",
    "github.com": "repos and gists",
    "arxiv.org": f"{dom['arxiv_papers']} distinct papers",
    "youtube.com": "talks and clips",
    "simonwillison.net": "only one-person blog in your top 10",
}
drows = "".join(f"""<div class="bar-row compact"><div class="top"><span>{d['domain']}<span class="g">{DGL[d['domain']]}</span></span><span class="v">{d['links']}</span></div>
  <div class="track" style="background:rgba(11,26,58,0.12)"><div class="fill" style="width:{d['links']/maxd*100:.1f}%;background:var(--ink)"></div></div></div>""" for d in top5)
tb = dom["type_breakdown"]
add("reading-diet", "t-mint", f"""
<div class="kicker">Your reading diet</div>
<div class="title" style="font-size:68px">{n(dom['unique_links'])} links from<br>{dom['unique_domains']} sites</div>
<div class="bars" style="margin-top:40px;gap:20px">{drows}</div>
<div style="display:flex;gap:24px;margin-top:40px">
  <div class="card" style="flex:1;padding:30px 34px;border-radius:28px;box-shadow:0 10px 0 var(--ink)">
    <div class="mega" style="font-size:110px;color:var(--sky-deep)">{tb['blog posts']}</div>
    <div style="font-size:28px;font-weight:800;margin-top:6px">blog posts</div></div>
  <div class="card" style="flex:1;padding:30px 34px;border-radius:28px;box-shadow:0 10px 0 var(--ink)">
    <div class="mega" style="font-size:110px;color:var(--coral)">{tb['papers']}</div>
    <div style="font-size:28px;font-weight:800;margin-top:6px">papers</div></div>
</div>
<div class="sub" style="margin-top:26px;font-weight:700;font-size:30px">Blogs beat papers 2 to 1. Still, about 1 link in 7 was a paper.</div>
<div style="flex:1"></div>
<div class="note" style="opacity:.9">The link you liked most often: Tim Gowers’ “A recent experience with ChatGPT 5.5 Pro,” in 3 different posts you liked.</div>
""")

# 11 fun facts
facts = [
    ("7 AM", "", "Your peak liking hour: 248 likes, 11% of the year. A morning scroller."),
    ("18 sec", "", 'Your fastest like, on <span class="handle">@stephenjwild.bsky.social</span>’s “I did not know this.”'),
    ("91 vs 49", "", "Posts you liked mentioning Claude vs. ChatGPT/OpenAI. Gemini: 12."),
    ("“interesting”", "sm", "Your most-used word, 11 times. It was."),
    ("#AIMECon2026", "sm", "Your one and only hashtag, used 9 times, all at the conference."),
    ("526 days", "", 'Oldest post you liked: an Aug 2024 one from <span class="handle">@jcsalterego.bsky.social</span>.'),
]
fh = "".join(f'<div class="fact"><div class="big {c}">{b}</div><div class="txt">{t}</div></div>' for b, c, t in facts)
add("fun-facts", "t-ice", f"""
<div class="blob" style="width:420px;height:420px;right:-170px;top:-160px;background:var(--butter)"></div>
<div class="kicker" style="color:var(--sky-deep)">Odds and ends</div>
<div class="title" style="font-size:70px">Fun facts</div>
<div class="facts">{fh}</div>
""")

# 12 closing
add("thanks", "t-sky", f"""
<div class="blob" style="width:420px;height:420px;right:-140px;top:-120px;background:var(--butter)"></div>
<div class="blob" style="width:130px;height:130px;right:200px;top:420px;background:var(--coral)"></div>
<div style="flex:0.55"></div>
<div class="kicker">That’s a wrap</div>
<div class="mega" style="font-size:200px;color:var(--white)">See you<br>in 2027.</div>
<div class="sub" style="margin-top:36px;font-weight:700">Thanks for the replies, reposts,<br>and the {PT['likes_received']} likes.</div>
<div style="flex:1"></div>
<div style="display:flex;align-items:center;gap:26px">
  <img src="{AVATAR}" style="width:120px;height:120px;border-radius:50%;border:6px solid var(--white)">
  <div><div style="font-size:40px;font-weight:800;color:var(--white)">{HANDLE}</div>
  <div style="font-size:28px;font-weight:600;margin-top:4px">levon003.github.io</div></div>
</div>
""")


# Cut to 10 slides (Bluesky carousel limit).
CUT = {"newcomers", "year-in-likes"}


# --- build + render ------------------------------------------------------------
def build():
    BUILD.mkdir(exist_ok=True)
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.png"):
        old.unlink()
    global slides
    slides = [s for s in slides if s[0] not in CUT]
    total = len(slides)
    paths = []
    for i, (name, theme, body) in enumerate(slides, 1):
        doc = f"""<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="../style.css"></head>
<body><div class="slide {theme}">{body}{footer(i, total)}</div></body></html>"""
        p = BUILD / f"{i:02d}-{name}.html"
        p.write_text(doc)
        paths.append(p)
    return paths


CHECK_JS = """
() => {
  const out = [];
  const W = 1080, H = 1350, M = 60;
  const footer = document.querySelector('.footer').getBoundingClientRect();
  for (const el of document.querySelectorAll('.slide *:not(.blob):not(.blob *)')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (el.closest('.footer')) continue;
    if (r.left < M || r.right > W - M || r.top < M) out.push(`edge: <${el.tagName.toLowerCase()} class="${el.className}"> ${Math.round(r.left)},${Math.round(r.top)} -> ${Math.round(r.right)},${Math.round(r.bottom)}`);
    if (r.bottom > footer.top - 16 && el.children.length === 0) out.push(`footer overlap: <${el.tagName.toLowerCase()}> "${(el.textContent||'').trim().slice(0,40)}" bottom=${Math.round(r.bottom)}`);
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') out.push(`h-overflow: <${el.tagName.toLowerCase()} class="${el.className}">`);
  }
  for (const img of document.images) if (!img.complete || img.naturalWidth === 0) out.push('broken image: ' + img.src);
  return out;
}
"""


def render(paths):
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
        for p in paths:
            page.goto(p.as_uri())
            page.evaluate("document.fonts.ready")
            page.wait_for_load_state("networkidle")
            problems = page.evaluate(CHECK_JS)
            png = OUT / (p.stem + ".png")
            page.screenshot(path=str(png), clip={"x": 0, "y": 0, "width": W, "height": H})
            print(f"{png.name}" + ("" if not problems else "  WARN:\n    " + "\n    ".join(problems)))
        browser.close()


if __name__ == "__main__":
    render(build())
