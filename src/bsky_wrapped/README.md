# bsky-wrapped

A "2026 Bluesky Wrapped" image carousel: analysis of my own posts and likes, rendered
as 1080×1350 slides and posted as a single Bluesky gallery post.

Posted 2026-12-03: https://bsky.app/profile/zwlevonian.bsky.social/post/3n3t3nzt7452q

## Pipeline

```bash
uv run --no-project python fetch_posts.py            # my posts -> data/author_feed.json (public API)
uv run --no-project python analyze_posts.py          # -> data/posts_findings.json
uv run --no-project --with pyyaml python scripts/analyze_likes.py         # _data/bsky_likes.yml -> data/likes_stats.json
uv run --no-project --with pyyaml python scripts/build_likes_findings.py  # -> data/likes_findings.json
cd render && uv run --no-project --with playwright python render.py       # -> slides/*.png
cd ../../bsky_link_history && uv run python ../bsky_wrapped/post_carousel.py  # posts publicly!
```

Some numbers in `render/render.py` and `scripts/build_likes_findings.py` (fun facts, theme
descriptions) are written by hand, so recheck them after refreshing the data.
