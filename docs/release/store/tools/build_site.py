"""Build docs/release/store/site/*.html from the Markdown drafts (needs pandoc).

Placeholders like {{SUPPORT_EMAIL}} stay in the HTML; fill_site.py fills them.
A {{IF_SENTRY: ...}} block becomes markup that fill_site.py keeps or drops.

Run from anywhere:  python docs/release/store/tools/build_site.py
"""
import re
import subprocess
import sys
from pathlib import Path

STORE = Path(__file__).resolve().parent.parent
SITE = STORE / "site"
TEMPLATE = Path(__file__).resolve().parent / "template.html"

PAGES = {
    "privacy-policy-he.md": "privacy-he.html",
    "privacy-policy-en.md": "privacy-en.html",
    "terms-he.md": "terms-he.html",
    "terms-en.md": "terms-en.html",
    "delete-account-he.md": "delete-account-he.html",
    "delete-account-en.md": "delete-account-en.html",
}

IF_OPEN = "{{IF_SENTRY: "


def mark_conditionals(md: str) -> str:
    out = []
    for line in md.splitlines():
        i = line.find(IF_OPEN)
        if i == -1:
            out.append(line)
            continue
        j = line.rstrip().rfind("}}")
        inner = line[i + len(IF_OPEN):j]
        if line[:i].strip() == "" and inner.lstrip().startswith("|"):
            # A table row: tag its first cell; fill_site.py drops the whole <tr>.
            inner = inner.replace("| ", '| <span class="if-sentry"></span>', 1)
            out.append(inner)
        else:
            out.append(line[:i] + f'<span class="if-sentry">{inner}</span>' + line[j + 2:])
    return "\n".join(out) + "\n"


def main() -> int:
    SITE.mkdir(exist_ok=True)
    for src, dst in PAGES.items():
        md = mark_conditionals((STORE / src).read_text(encoding="utf-8"))
        html = subprocess.run(
            ["pandoc", "-f", "markdown", "-t", "html5", "--standalone",
             "--template", str(TEMPLATE)],
            input=md, capture_output=True, text=True, check=True,
        ).stdout
        (SITE / dst).write_text(html, encoding="utf-8")
        print("wrote", dst)
    return 0


if __name__ == "__main__":
    sys.exit(main())
