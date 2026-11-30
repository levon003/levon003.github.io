# gottlieb-bot

A Bluesky art bot ([@gottlieb-blasts.bsky.social](https://bsky.app/profile/gottlieb-blasts.bsky.social)) that posts
generated variants of Adolph Gottlieb's Burst paintings, taking turns: *Under and Over* (1959), *Blast I* (1957), then
*Blues* (1962). Each post is just the title with a Roman numeral, numbered per painting from X (`Under and Over X`,
`Blast X`, `Blues X`, …), plus alt text. Every painting is rendered at 1:2, whatever the original's proportions:
*Blues* is 3:4, so its elements keep their sizes relative to the width and the extra height goes to the ground.

The Under and Over generator is forked from the blog post's (`files/gottlieb/gottlieb.js`,
[the post](https://levon003.github.io/2026/11/26/under-and-over.html)) and still draws the same painting for the same
seed and knobs (`test/parity.test.js` checks this pixel for pixel, but it's fine if we make the decision to drift in
the future; the blog post is static, the art bot is not. If we do, drop or update `test/parity.test.js`).

## Layout

```
lib/brush.js                 seeded RNG, noise, brush primitives (softFill, ribbon, dryStroke, brushStroke, grain)
paintings/under_and_over.js  each painting: KNOBS, render(canvas, seed, knobs, makeCanvas) → { visible, uncovered }, alt
paintings/blast_i.js
paintings/blues.js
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
node post.js --dry-run --painting blast_i --seed 12345   # writes out/dry-run/blast_i-12345.jpg
```

## Setup

Requires Node ≥ 22.

```bash
npm ci
npm test
node grid.js blast_i --mode surprise --rejected   # contact sheet in out/blast_i-surprise/
node post.js --dry-run                            # render the next post into out/dry-run/ without posting
```

`post.js` also takes `--painting <id>` and `--seed <n>` to choose what it renders (and posts, without `--dry-run`).

Credentials live in `~/.config/gottlieb-bot/env` (mode 600; override the path with `GOTTLIEB_BOT_ENV`), with
`BSKY_IDENTIFIER` (the account's DID or handle; `BSKY_USERNAME` is used if it's unset) and `BSKY_APP_PASSWORD` (an app
password).

State lives in `~/.local/state/gottlieb-bot/` (override with `GOTTLIEB_BOT_STATE`, as the systemd service does):
- `state.json`: per-painting counters and the last painting posted
- `posts.jsonl`: one line per post, with seed, knobs and post URI
- `images/`: a copy of every posted image

The counter advances only after a post succeeds.

## Profile art

`profile_art.js` renders the account's avatar and banner into `out/` and uploads them:

```bash
mkdir -p out   # profile_art.js doesn't create it
node profile_art.js avatar under_and_over 3 --out out/avatar.jpg                     # 1000x1000, centred on the sun/disc
node profile_art.js banner 11,s102,s103,s104,s105,16 --gradient --out out/banner.jpg # 3000x1000, six panels; "s" = Surprise me draw
node profile_art.js upload out/avatar.jpg out/banner.jpg                             # set both on the account
```

The examples are the account's current art, made when the rotation had only two paintings; the same banner command now
puts *Blues* in every third panel. See the header of `profile_art.js` for all options.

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

The service runs straight from this checkout. Run `npm test` and a `--dry-run` after changing a painting.

## Deployment

The service is running on an exe.dev VM tied to Zach's account. That may change in the future.

To deploy a change, `git pull` in the VM's checkout (`/home/exedev/levon003.github.io`); the next timer run uses it.
Run `npm ci` too if dependencies changed.

`systemd/gottlieb-bot.service` is specific to that VM. To move hosts:
- Edit the service's `User`, `WorkingDirectory`, `EnvironmentFile`, `GOTTLIEB_BOT_STATE`, `ReadWritePaths` and the
  node path in `ExecStart` (currently `/usr/local/bin/node`), then install it as above.
- Copy the credentials file (`~/.config/gottlieb-bot/env`).
- Copy the state directory (`~/.local/state/gottlieb-bot/`). Without `state.json`, numbering restarts at X and
  repeats titles that have already been posted.
