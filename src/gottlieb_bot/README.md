# gottlieb-bot

A Bluesky art bot ([@gottlieb-blasts.bsky.social](https://bsky.app/profile/gottlieb-blasts.bsky.social)) that posts
generated variants of Adolph Gottlieb's Burst paintings, taking turns: *Under and Over* (1959), then *Blast I* (1957).
Each post is just the title with a Roman numeral, numbered per painting from X (`Under and Over X`, `Blast X`, …), plus
alt text.

The Under and Over generator is forked from the blog post's (`files/gottlieb/gottlieb.js`,
[the post](https://levon003.github.io/2026/11/26/under-and-over.html)) and still draws the same painting for the same
seed and knobs (`test/parity.test.js` checks this pixel for pixel).

## Layout

```
lib/brush.js                 seeded RNG, noise, brush primitives (softFill, ribbon, dryStroke, brushStroke, grain)
paintings/under_and_over.js  each painting: KNOBS, render(canvas, seed, knobs, makeCanvas) → { visible, uncovered }, alt
paintings/blast_i.js
paintings/index.js           the rotation (add a Burst painting here)
surprise.js                  "Surprise me" plus the framing guard
post.js                      render the next variant and post it
grid.js                      contact sheets for review
profile_art.js               the account's avatar and banner (and uploading them)
systemd/                     the service and timer
```

## Surprise me and the framing guard

As on the blog's explorer, each knob flips a coin: heads, a value in the near-original range; tails, anywhere in the
slider range. The draw is rendered small, then thrown out and redrawn if any element is more than 75% out of frame, or
if the disc is more than 90% hidden under the dark mass (partial cover is fine). About 2% of draws are redrawn, all for
a hidden disc. The seed determines the knobs, so any post can be reproduced from its logged seed:

```bash
node -e 'import("./surprise.js").then(async ({renderSurprise}) => { const {byId} = await import("./paintings/index.js");
  require("fs").writeFileSync("out.jpg", renderSurprise(byId.blast_i, 12345).canvas.toBuffer("image/jpeg", 92)); })'
```

## Setup

Requires Node ≥ 22 (installed at `/usr/local/bin/node`).

```bash
npm ci
npm test
node grid.js blast_i --mode surprise --rejected   # contact sheet in out/blast_i-surprise/
node post.js --dry-run                            # render the next post into out/dry-run/ without posting
```

Credentials live in `~/.config/gottlieb-bot/env` (mode 600), with `BSKY_IDENTIFIER` (the account's DID),
`BSKY_USERNAME` and `BSKY_APP_PASSWORD` (an app password).

State lives in `~/.local/state/gottlieb-bot/`:
- `state.json`: per-painting counters and the last painting posted
- `posts.jsonl`: one line per post, with seed, knobs and post URI
- `images/`: a copy of every posted image

The counter advances only after a post succeeds.

## Running on a schedule

A systemd timer posts every 3 hours (00:00, 03:00, … UTC). `Persistent=true` makes up a run missed while the machine
was down.

```bash
sudo cp systemd/gottlieb-bot.service systemd/gottlieb-bot.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now gottlieb-bot.timer
systemctl list-timers gottlieb-bot.timer      # next run
sudo systemctl start gottlieb-bot.service     # post one now
journalctl -u gottlieb-bot.service -e         # logs
```

The service runs straight from this checkout, so whatever is checked out here is what posts. Run `npm test` and a
`--dry-run` after changing a painting.
