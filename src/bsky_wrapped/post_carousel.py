"""Post the Wrapped slides to Bluesky as one gallery (carousel) post.

Reads BSKY_HANDLE / BSKY_APP_PASSWORD from ../bsky_link_history/.env.
  cd ../bsky_link_history && uv run python ../bsky_wrapped/post_carousel.py [--dry-run]
"""
import os
import sys
from pathlib import Path

from atproto import Client, models
from dotenv import load_dotenv

HERE = Path(__file__).resolve().parent
load_dotenv(HERE.parent / "bsky_link_history" / ".env")

CAPTION = "waow"

ALT = {
    "01-cover.png": "Title slide: '2026: Your year on Bluesky, wrapped.' with my avatar and handle @zwlevonian.bsky.social. 120 posts. 2,354 likes. One very specific feed. Wrapped by Claude Opus 5.5.",
    "02-numbers.png": "The year in numbers: 'You showed up. Almost every day.' 120 posts (56 new posts, 64 replies). 2,354 likes given (about 7 a day, across 943 accounts). 400 likes received (plus 43 reposts and 12 quotes). 151-day like streak (Jan 27 to Jun 26). You liked something on 333 of 336 days.",
    "03-best-post.png": "My #1 post of 2026: 'Zero words. Biggest hit.' A June 13 post with no text that quotes @davekarpf.bsky.social ('Software ate the world, and then finance ate the software industry, and now here we are.') and attaches a screenshot ending 'Look toward the scarcity, not the abundance.' 43 likes, 10 reposts, 1 reply. 10 reposts, my most all year.",
    "04-runners-up.png": "The runners-up: 'Wikipedia, agents, and a city game.' #2 (Jan 10, 32 likes, 9 reposts): flagging @tilmanbayer.bsky.social's 'AI finds errors in 90% of October's Featured Articles.' #3 (Oct 30, 48 likes, most likes all year): 'Unfortunately, addictive for me in the same way Civilization is,' on @andymasley.bsky.social's vibecoded city game. #4 (Jan 15, 29 likes): 'I like the idea of more CS pedagogy focused on understanding real-world complex codebases.' #5 (Jan 9, 23 likes): my blog roundup of @dollspace.gay's Verification-Driven Development. My top 5 earned 44% of my likes.",
    "05-what-you-posted.png": "What I posted about: 'Tinkering got the love.' Bar chart of my post themes: AI Goes to School (16 posts, 40 likes), Agentic Tinkerer (15 posts, 147 likes), Live-Posting #AIMECon2026 (13 posts, 10 likes), Blog-to-Bluesky Pipeline (10 posts, 46 likes), Wikipedia Detective (7 posts, 53 likes), Pacific Northwest Snack Report (6 posts, 16 likes). A posts-per-month chart spikes at 31 in October, during the AIME-Con conference.",
    "06-top-accounts.png": "The accounts I liked most: 1. @davidcrespo.bsky.social, 69 likes (evidence-first, pro-LLM takes and Claude Code tips). 2. @gracekind.net, 55 (wry one-liners on LLM weirdness). 3. @simonwillison.net, 41 (first looks at every new model; pelicans on bicycles). 4. @emollick.bsky.social, 41 (what frontier models can suddenly do). 5. @tedunderwood.com, 39 (a humanist's measured AI optimism). 943 accounts got a like, 664 of them exactly one.",
    "07-what-you-liked.png": "What I liked: 'A third jokes. The rest? Mostly AI.' Share of liked posts by theme: Jokes & Small Joys 33%, Model Watch 14%, Agents & Code 13%, AI vs. the Academy 12%, Show Me the Evidence 11%, Politics & Posting 7%, School Days 5%, Is Claude OK? 3%. Rough keyword sort, give or take 5 points.",
    "08-reading-diet.png": "My reading diet: 1,484 links from 687 sites. Top domains: substack.com 97, github.com 65, arxiv.org 62, youtube.com 39, simonwillison.net 36. 453 blog posts vs. 223 papers: blogs beat papers 2 to 1. Most-repeated link: Tim Gowers' 'A recent experience with ChatGPT 5.5 Pro,' in 3 different posts I liked.",
    "09-fun-facts.png": "Fun facts. 7 AM: my peak liking hour (248 likes, 11% of the year). 18 seconds: my fastest like, on @stephenjwild.bsky.social's 'I did not know this.' 91 vs 49: liked posts mentioning Claude vs. ChatGPT/OpenAI (Gemini: 12). 'interesting': my most-used word, 11 times. #AIMECon2026: my one and only hashtag, used 9 times. 526 days: the oldest post I liked, from @jcsalterego.bsky.social in Aug 2024.",
    "10-thanks.png": "Closing slide: 'That's a wrap. See you in 2027.' Thanks for the replies, reposts, and the 400 likes. @zwlevonian.bsky.social, levon003.github.io.",
}


def main(dry_run: bool):
    files = sorted((HERE / "slides").glob("*.png"))
    assert [f.name for f in files] == list(ALT), [f.name for f in files]
    if dry_run:
        for f in files:
            print(f.name, len(ALT[f.name]), "chars")
        return
    client = Client()
    client.login(os.environ["BSKY_HANDLE"], os.environ["BSKY_APP_PASSWORD"])
    items = []
    for f in files:
        blob = client.upload_blob(f.read_bytes()).blob
        items.append(models.AppBskyEmbedGallery.Image(
            alt=ALT[f.name], image=blob,
            aspect_ratio=models.AppBskyEmbedDefs.AspectRatio(width=1080, height=1350)))
        print("uploaded", f.name)
    post = client.send_post(text=CAPTION, embed=models.AppBskyEmbedGallery.Main(items=items), langs=["en"])
    rkey = post.uri.rsplit("/", 1)[-1]
    print(post.uri)
    print(f"https://bsky.app/profile/{os.environ['BSKY_HANDLE']}/post/{rkey}")


if __name__ == "__main__":
    main("--dry-run" in sys.argv)
