"""Export Pocket workbook cell values and formulas for local research (not game data).

python3 tools/extract_workbook.py wingspan-pocket-20260729.xlsx
Uses Python's standard library. Node reads the existing JS roster for comparison.
"""
import argparse
import csv
import json
from pathlib import Path
import posixpath
import re
import subprocess
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


def col_index(ref):
    n = 0
    for ch in re.match(r'[A-Z]+', ref)[0]:
        n = n * 26 + ord(ch) - 64
    return n - 1


def sheets(archive):
    strings = [''.join(t.text or '' for t in s.findall('.//{*}t'))
               for s in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
    rels = {r.attrib['Id']: r.attrib['Target'] for r in ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))}
    book = ET.fromstring(archive.read('xl/workbook.xml'))
    for sheet in book.findall('.//{*}sheet'):
        rel = rels[sheet.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']]
        xml = ET.fromstring(archive.read(posixpath.normpath(posixpath.join('xl', rel)).lstrip('/')))
        cells, formulas = {}, {}
        for cell in xml.findall('.//{*}sheetData/{*}row/{*}c'):
            ref, typ = cell.attrib['r'], cell.get('t')
            value, formula = cell.find('{*}v'), cell.find('{*}f')
            if formula is not None:
                formulas[ref] = dict(text=formula.text, **formula.attrib)
            if typ == 'inlineStr':
                text = ''.join(t.text or '' for t in cell.findall('.//{*}t'))
            elif value is not None:
                text = value.text or ''
                if typ == 's':
                    text = strings[int(text)]
            elif formula is None:
                continue  # formatting, not data
            else:
                text = ''
            row = int(re.search(r'\d+$', ref)[0]); cells[row, col_index(ref)] = text
        width = max(c for _, c in cells) + 1
        rows = [[cells.get((r, c), '') for c in range(width)] for r in range(1, max(r for r, _ in cells) + 1)]
        yield sheet.attrib['name'], rows, formulas


def write_csv(path, rows):
    with path.open('w', encoding='utf-8', newline='') as f:
        csv.writer(f).writerows(rows)


def number(value):
    # One egg-cost cell contains a space rather than an Excel blank.
    raw = value.strip() or '0'
    n = float(raw)
    if n < 0 or not n.is_integer():
        raise ValueError(f'Expected a non-negative whole number, got {value!r}')
    return int(n)


def reference(rows, goals):
    headings = rows[1]
    birds = []
    for i, row in enumerate(rows[4:], 5):
        cost = dict(zip(headings[6:13], map(number, row[6:13])))
        reverse = dict(zip(headings[17:22], map(number, row[17:22])))
        if sum(cost.values()) != number(row[13]) or sum(reverse.values()) not in (1, 2):
            raise ValueError(f'Check total cost or reverse foods at Bird cards row {i}')
        birds.append(dict(row=i, name=row[0], scientific=row[1], points=number(row[2]),
                          egg_limit=number(row[3]), color=row[4], power_raw=row[5], cost=cost,
                          total_cost=number(row[13]), wingspan_cm=number(row[14]), beak=row[15],
                          flavor=row[16], reverse=reverse, goal_cache=dict(zip(headings[22:], row[22:]))))
    if len({b['scientific'] for b in birds}) != len(birds):
        raise ValueError('Duplicate scientific name; do not silently merge rows.')
    return dict(birds=birds, goal_statistics={h: dict(listed=p, calculated=q)
                for h, p, q in zip(headings[22:], rows[2][22:], rows[3][22:])},
                goals=[dict(row=i, text=g[0], proportion=float(g[1]) if g[1] else None,
                            proportion_note=g[2], note=g[3], automa_marker=g[4])
                       for i, g in enumerate(goals[1:], 2)])


def export(path, out):
    out.mkdir(parents=True, exist_ok=True)
    tables, formulas = {}, {}
    with ZipFile(path) as archive:
        for name, rows, expressions in sheets(archive):
            tables[name] = rows; formulas[name] = expressions
            write_csv(out / (name.lower().replace(' ', '-') + '.csv'), rows)
    (out / 'formulas.json').write_text(json.dumps(formulas, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    rows = tables['Bird cards']
    if rows[1][:2] != ['common name', 'scientific name'] or rows[0][17] != 'reverse':
        raise ValueError('Bird sheet layout changed; inspect raw CSV before matching.')
    model = reference(rows, tables['Goals'])
    (out / 'reference.json').write_text(json.dumps(model, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    powers = {}
    for b in model['birds']:
        powers.setdefault(b['power_raw'], []).append(b['name'])
    write_csv(out / 'powers.csv', [['raw power', 'count', 'birds'],
              *[[p, len(names), '; '.join(names)] for p, names in sorted(powers.items())]])
    # Match the in-game scientific name first, never collapse distinct herons by similarity.
    game = json.loads(subprocess.check_output(['node', '-e', '''const fs = require('node:fs'), vm = require('node:vm');
console.log(vm.runInNewContext('const WORKBOOK_ROWS = [];\\n' + fs.readFileSync('js/data.js','utf8') + '\\nJSON.stringify(FAN_BIRDS.map(b=>[b.name,b.sci]))'));'''], cwd=ROOT, text=True))
    by_sci = {s.casefold(): n for n, s in game}
    by_name = {n.casefold(): s for n, s in game}
    cross = [['sheet row', 'workbook common name', 'workbook scientific name', 'match', 'game common name']]
    for rownum, (name, sci, *_) in enumerate(rows[4:], 5):
        match = by_sci.get(sci.strip().casefold())
        if match:
            status = 'same names' if match.casefold() == name.casefold() else 'scientific alias'
        else:
            status = 'review taxonomy' if name.casefold() in by_name else 'workbook only'
        cross.append([rownum, name, sci, status, match or ''])
    write_csv(out / 'roster-crosswalk.csv', cross)
    matched = {r[4] for r in cross[1:] if r[4]}
    write_csv(out / 'game-unmatched.csv', [['game common name', 'scientific name'], *[b for b in game if b[0] not in matched]])
    print(f'{len(rows)-4} birds, {len(tables["Goals"])-1} goals, {len(matched)} scientific matches; exported to {out}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    parser.add_argument('--out', type=Path, default=ROOT / '.local/workbook')
    args = parser.parse_args()
    export(args.workbook, args.out)
