"""Copy a built colour app here and give it a link preview.

    python3 publish.py <built colors.html> <folder>     e.g. 4_elm/kitchen-v17

The folder must be listed in PAGES. Its preview.jpg (1200x630) is the image
shown in iMessage, Slack, etc. The tags go into <head> right after <title>,
so crawlers that read only the start of the (large) page still find them.
"""
import html
import sys
from pathlib import Path

SITE = "https://nathanielobrown.github.io/cad-public/"
HERE = Path(__file__).parent

PAGES = {
    "4_elm/kitchen-v17": dict(
        title="4 Elm Kitchen v17 — finishes",
        description="Try paint, wood, tile, countertop and floor finishes on a 3D model of the 4 Elm kitchen.",
    ),
}


def tags(folder: str, title: str, description: str) -> str:
    url = f"{SITE}{folder}/"
    image = f"{url}preview.jpg"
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
    page = PAGES[folder]
    if not (HERE / folder / "preview.jpg").exists():
        sys.exit(f"{folder}/preview.jpg is missing")
    text = Path(src).read_text()
    end = text.index("</title>") + len("</title>")
    text = text[:end] + "\n" + tags(folder, **page) + text[end:]
    out = HERE / folder / "index.html"
    out.write_text(text)
    print(f"wrote {out.relative_to(HERE)}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
