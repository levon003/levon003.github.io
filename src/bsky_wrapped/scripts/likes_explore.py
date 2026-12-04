import sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from load_likes import load
from collections import Counter, defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.parse import urlparse
TZ = ZoneInfo("America/Los_Angeles")
d = load()
def ts(s): return datetime.fromisoformat(s.replace("Z", "+00:00"))
def did_of(uri): return uri.split("/")[2]
handle = {}
for e in sorted(d, key=lambda e: e['liked_at']):
    handle[e['author_did']] = e['author_handle']
y = [e for e in d if e['liked_at'].startswith('2026')]
pre = [e for e in d if e['liked_at'] < '2026']
def uris(e): return e.get('all_post_uris') or [e['post_uri']]
cnt26 = Counter(did_of(u) for e in y for u in uris(e))
cntpre = Counter(did_of(u) for e in pre for u in uris(e))
cntall = cnt26 + cntpre
print("distinct accounts 2026", len(cnt26))
for did, c in cnt26.most_common(25):
    print(c, cntpre.get(did,0), handle.get(did, did))
print("--- newcomers")
for did, c in sorted(cnt26.items(), key=lambda x: -(x[1]-3*cntpre.get(x[0],0)))[:12]:
    print(c, cntpre.get(did,0), handle.get(did,did))
print("--- all-time top")
for did, c in cntall.most_common(12): print(c, handle.get(did,did))
print("--- pre-2026 top")
for did, c in cntpre.most_common(12): print(c, handle.get(did,did))
# months
m = Counter(); day = Counter(); wd = Counter(); hr = Counter()
for e in y:
    t = ts(e['liked_at']).astimezone(TZ); w = len(uris(e))
    m[t.strftime('%Y-%m')] += w; day[t.date().isoformat()] += w; wd[t.strftime('%a')] += w; hr[t.hour] += w
print(sorted(m.items())); print(day.most_common(8)); print(wd); print(sorted(hr.items()))
# UTC year boundary check
print("entries with 2026 liked_at in Pacific but 2025:", sum(1 for e in y if ts(e['liked_at']).astimezone(TZ).year==2025))
print("late dec 2025 pacific->2026?", sum(1 for e in pre if ts(e['liked_at']).astimezone(TZ).year==2026))
print("self likes", cnt26.get('did:plc:fi73esdhzesw3xdqtzfsmt3g'))
print("with links", sum(1 for e in y if e['links']))
