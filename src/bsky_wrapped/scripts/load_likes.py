"""Shared loader for _data/bsky_likes.yml (cached to a pickle for speed)."""
import pickle
from pathlib import Path
import yaml

REPO = Path(__file__).resolve().parents[3]
SRC = REPO / "_data" / "bsky_likes.yml"
CACHE = Path(__file__).resolve().parent.parent / "data" / ".likes_cache.pkl"


def load():
    if CACHE.exists() and CACHE.stat().st_mtime > SRC.stat().st_mtime:
        return pickle.loads(CACHE.read_bytes())
    with SRC.open() as f:
        data = yaml.load(f, Loader=yaml.CSafeLoader)
    CACHE.write_bytes(pickle.dumps(data))
    return data
