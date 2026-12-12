"""Fill the placeholders in docs/release/store/site/ and write ready-to-upload pages.

Plain Python 3, no packages. Usage:
  1. copy site.config.example.json to site.config.json (next to this file) and fill it in
  2. python docs/release/store/tools/fill_site.py
  3. upload everything in docs/release/store/site-out/ to the coachflow-site repo
Don't commit site-out/ or site.config.json to this repo.
"""
import json
import re
import shutil
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
SITE = TOOLS.parent / "site"
OUT = TOOLS.parent / "site-out"
CONFIG = TOOLS / "site.config.json"


def main() -> int:
    if not CONFIG.exists():
        print(f"missing {CONFIG}; copy site.config.example.json and fill it in")
        return 1
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    sentry = bool(cfg.pop("SENTRY_IN_BUILD", False))
    OUT.mkdir(exist_ok=True)
    left = set()
    for page in SITE.iterdir():
        if page.suffix not in (".html", ".css"):
            continue
        text = page.read_text(encoding="utf-8")
        if sentry:
            text = text.replace('<span class="if-sentry"></span>', "")
            text = re.sub(r'<span class="if-sentry">(.*?)</span>', r"\1", text, flags=re.S)
        else:
            text = re.sub(r"<tr[^>]*>(?:(?!</tr>).)*if-sentry(?:(?!</tr>).)*</tr>\s*", "", text, flags=re.S)
            text = re.sub(r'\s?<span class="if-sentry">.*?</span>', "", text, flags=re.S)
        for key, value in cfg.items():
            text = text.replace("{{" + key + "}}", str(value))
        left |= set(re.findall(r"\{\{([A-Z_]+)\}\}", text))
        (OUT / page.name).write_text(text, encoding="utf-8")
    if left:
        print("still unfilled:", ", ".join(sorted(left)))
        return 1
    print(f"done: {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
