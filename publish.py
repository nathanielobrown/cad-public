"""Copy a built colour app here and give it a link preview.

    python3 publish.py <built colors.html> <folder>     e.g. 4_elm/kitchen-v17

The folder must be listed in PAGES. A page's `files` are copied from beside
the built page into the folder under their published names, so a republish
keeps them current. Its preview.jpg (1200x630) is the image
shown in iMessage, Slack, etc. The tags go into <head> right after <title>,
so crawlers that read only the start of the page still find them.

Inline scripts over BIG bytes move to <folder>/assets/<hash>.js, loaded by
plain <script src> tags in the same order, so they run as before. Without
this the page is several MB, and Apple's link previews (iMessage) give up on
any page over about 1-3 MB ("Frame load interrupted"). The built page in the
cad repo stays one self-contained file.
"""
import hashlib
import html
import re
import sys
from pathlib import Path

SITE = "https://nathanielobrown.github.io/cad-public/"
HERE = Path(__file__).parent
BIG = 50_000

PAGES = {
    "4_elm/kitchen-v17": dict(
        title="4 Elm Kitchen v17 — finishes",
        description="Try paint, wood, tile, countertop and floor finishes on a 3D model of the 4 Elm kitchen.",
        files={"cabinet-quote.pdf":
               "2026-12-01 4 Elm Kitchen Redesign v17 Cabinets and Pantry - cabinet quote.pdf"},
    ),
}


def tags(folder: str, title: str, description: str) -> str:
    url = f"{SITE}{folder}/"
    # The content hash in the query makes apps that cache previews by URL
    # fetch a new image when preview.jpg changes.
    v = hashlib.sha256((HERE / folder / "preview.jpg").read_bytes()).hexdigest()[:8]
    image = f"{url}preview.jpg?v={v}"
    t, d = html.escape(title), html.escape(description)
    return "\n".join([
        f'<meta name="description" content="{d}">',
        f'<meta property="og:type" content="website">',
        f'<meta property="og:site_name" content="CAD designs">',
        f'<meta property="og:title" content="{t}">',
        f'<meta property="og:description" content="{d}">',
        f'<meta property="og:url" content="{url}">',
        f'<meta property="og:image" content="{image}">',
        f'<meta property="og:image:width" content="1200">',
        f'<meta property="og:image:height" content="630">',
        f'<meta property="og:image:alt" content="3D view of the kitchen">',
        f'<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:title" content="{t}">',
        f'<meta name="twitter:description" content="{d}">',
        f'<meta name="twitter:image" content="{image}">',
    ])


def main(src: str, folder: str) -> None:
    folder = folder.strip("/")
    page = dict(PAGES[folder])
    files = page.pop("files", {})
    if not (HERE / folder / "preview.jpg").exists():
        sys.exit(f"{folder}/preview.jpg is missing")
    text = Path(src).read_text()
    end = text.index("</title>") + len("</title>")
    text = text[:end] + "\n" + tags(folder, **page) + text[end:]
    assets = HERE / folder / "assets"
    assets.mkdir(exist_ok=True)
    keep = set()

    def split(m: re.Match) -> str:
        body = m.group(1)
        if len(body.encode()) < BIG:
            return m.group(0)
        name = hashlib.sha256(body.encode()).hexdigest()[:12] + ".js"
        (assets / name).write_text(body)
        keep.add(name)
        return f'<script src="assets/{name}"></script>'

    text = re.sub(r"<script>(.*?)</script>", split, text, flags=re.S)
    for old in assets.glob("*.js"):
        if old.name not in keep:
            old.unlink()
    out = HERE / folder / "index.html"
    out.write_text(text)
    for name, built in files.items():
        (HERE / folder / name).write_bytes((Path(src).parent / built).read_bytes())
        print(f"copied {folder}/{name}")
    print(f"wrote {out.relative_to(HERE)} ({len(text.encode()):,} bytes) and {len(keep)} scripts in assets/")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
