"""Sync the static gallery with the workbook roster and bird SVGs."""
import argparse
from html import escape, unescape
import json
from pathlib import Path
import re
import unicodedata
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent.parent
GALLERY = ROOT / 'portraits.html'
START = '<!-- GENERATED PORTRAITS START -->'
END = '<!-- GENERATED PORTRAITS END -->'


def slug(name):
    ascii_name = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', ascii_name.lower()).strip('-')


def preview(name, scientific, asset_slug, svg):
    reference = Path('assets/comparison') / (asset_slug + '.jpg')
    name = escape(name)
    if (ROOT / reference).is_file():
        previous = f'<img src="{escape(reference.as_posix())}" alt="Procedural {name}"><figcaption>Previous · 110 px</figcaption>'
    else:
        previous = '<div class="no-reference" aria-hidden="true"></div><figcaption>No p5.js reference</figcaption>'
    full = ''
    if svg:
        url = escape(svg.relative_to(ROOT).as_posix())
        title = ElementTree.parse(svg).getroot().find('{http://www.w3.org/2000/svg}title')
        description = escape(title.text) if title is not None and title.text else name
        current = f'<img src="{url}" alt="{description}"><figcaption>SVG · 110 px</figcaption>'
        full = f'<a href="{url}"><img src="{url}" alt="Enlarge {name} portrait"></a>'
    else:
        current = '<div class="no-reference" aria-hidden="true"></div><figcaption>SVG not yet available</figcaption>'
    sci = f'<i>{escape(scientific)}</i>' if scientific else ''
    return (f'<article><h2>{name}</h2>{sci}<div><figure>{previous}</figure>'
            f'<figure>{current}</figure></div>{full}</article>\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Check coverage without editing HTML')
    args = parser.parse_args()
    html = GALLERY.read_text(encoding='utf-8')
    if START not in html or END not in html:
        parser.error('Gallery is missing generated-section markers')
    before, _, tail = html.partition(START)
    _, _, after = tail.partition(END)
    deck = (ROOT / 'js/workbook-deck.js').read_text(encoding='utf-8')
    birds = json.loads(deck.split('const WORKBOOK_ROWS = ', 1)[1].strip().removesuffix(';'))
    assets = {p.stem: p for p in (ROOT / 'assets/birds').glob('*.svg')}
    art = (ROOT / 'js/art.js').read_text(encoding='utf-8')
    by_species = dict(re.findall(r"'([^']+)': 'assets/birds/([^']+)\.svg'", art))
    existing_species = {unescape(s) for s in re.findall(r'</h2><i>([^<]+)</i>', before)}
    used_assets = set(re.findall(r'src="assets/birds/([^"\n]+)\.svg"', before))
    entries, placeholders = [], []
    for bird in sorted(birds, key=lambda b: b['name'].casefold()):
        if bird['sci'] in existing_species:
            continue
        key = by_species.get(bird['sci'], slug(bird['name']))
        card = preview(bird['name'], bird['sci'], key, assets.get(key))
        if key in assets:
            entries.append(card)
            used_assets.add(key)
        else:
            placeholders.append(card)
    for key in sorted(assets.keys() - used_assets):
        entries.append(preview(key.replace('-', ' ').title(), '', key, assets[key]))
    if placeholders:
        entries.append(f'<h2 class="gallery-section">Awaiting SVG artwork ({len(placeholders)})</h2>\n')
        entries.extend(placeholders)
    updated = before + START + '\n' + ''.join(entries) + END + after
    if updated != html:
        if args.check:
            parser.error('Gallery is out of sync; run python3 tools/sync_portraits.py')
        GALLERY.write_text(updated, encoding='utf-8')
    print(f'portraits.html covers {len(birds)} workbook species and all {len(assets)} bird SVGs')


if __name__ == '__main__':
    main()
