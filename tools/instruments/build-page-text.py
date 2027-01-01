#!/usr/bin/env python3
"""Writes the instrument sections of the sohl.com pages from docs/instrument-text.md.

Usage: python3 -I tools/instruments/build-page-text.py <sohl-com folder>
Safe to run again: it replaces what it wrote before (between vw-text markers).
"""
import pathlib
import re
import sys

MASTER = pathlib.Path(__file__).resolve().parents[2] / 'docs' / 'instrument-text.md'
TITLES = {'how': 'How to play', 'differs': 'Differences from the real instrument', 'sources': 'Sources'}


def parse(text):
    refs, pages, page, block, part, ref = {}, {}, None, None, None, None
    for line in text.split('\n'):
        if line.startswith('== '):
            kind, _, rest = line[3:].partition(' ')
            part = ref = None
            if kind == 'ref':
                ref, block = rest.strip(), None
                if ref in refs:
                    sys.exit('reference written twice: ' + ref)
                refs[ref] = ''
            elif kind == 'page':
                page, block = rest.strip(), None
                pages[page] = []
            elif kind == 'block':
                key, _, heading = rest.partition('|')
                block = {'id': key.strip(), 'heading': heading.strip(), 'parts': {}}
                pages[page].append(block)
        elif line.startswith('-- ') and block is not None:
            part = line[3:].strip()
            block['parts'][part] = {'text': [], 'cites': []}
        elif ref:
            refs[ref] = (refs[ref] + ' ' + line.strip()).strip()
        elif part:
            m = re.match(r'^\* ([\w-]+) \| (.+)$', line)
            if m:
                block['parts'][part]['cites'].append((m.group(1), m.group(2)))
            else:
                block['parts'][part]['text'].append(line)
    return refs, pages


def body(refs, part):
    out = '\n'.join(part['text']).strip()
    if part['cites']:
        lines = []
        for key, label in part['cites']:
            if key not in refs:
                sys.exit('unknown reference: ' + key)
            lines.append(f'- **{label}:** {refs[key]}')
        out += '\n\n' + '\n'.join(lines)
    return out


def wrap(ident, inner):
    return f'<!-- vw-text:{ident} -->\n{inner}\n<!-- /vw-text -->\n\n'


def details(title, inner):
    return f'<details>\n<summary>{title}</summary>\n\n{inner}\n\n</details>'


def heading_span(text, heading):
    m = re.search(r'^## ' + re.escape(heading) + r'[ \t]*$', text, re.M)
    if not m:
        sys.exit('heading not found: ' + heading)
    n = re.search(r'^## ', text[m.end():], re.M)
    return m.start(), m.end() + n.start() if n else len(text)


def build(path, blocks, refs):
    text = path.read_text()
    text = re.sub(r'<!-- vw-text:[\w-]+ -->\n.*?<!-- /vw-text -->\n\n?', '', text, flags=re.S)
    by_id = {b['id']: b for b in blocks}
    for b in blocks:
        if b['id'].startswith('_'):
            continue
        inner = '\n\n'.join(details(TITLES[k], body(refs, b['parts'][k]))
                            for k in ('how', 'differs', 'sources') if k in b['parts'])
        _, end = heading_span(text, b['heading'])
        text = text[:end].rstrip() + '\n\n' + wrap(b['id'], inner) + text[end:]
    if '_all' in by_id:
        first = next(b for b in blocks if not b['id'].startswith('_'))
        start = min(heading_span(text, b['heading'])[0] for b in blocks if not b['id'].startswith('_'))
        inner = details('Differences that apply to all of these', body(refs, by_id['_all']['parts']['differs']))
        text = text[:start] + wrap('all', inner) + text[start:]
    if '_page' in by_id:
        section = wrap('page-sources', body(refs, by_id['_page']['parts']['sources']))
        if re.search(r'^## Sources[ \t]*$', text, re.M):
            start, end = heading_span(text, 'Sources')
            text = text[:start] + '## Sources\n\n' + section + text[end:]
        else:
            text = text.rstrip() + '\n\n## Sources\n\n' + section
    path.write_text(text.rstrip() + '\n')


def main():
    site = pathlib.Path(sys.argv[1])
    refs, pages = parse(MASTER.read_text())
    for page, blocks in pages.items():
        build(site / 'content/posts' / f'playing-virtual-woodwind-{page}.md', blocks, refs)
    used = {key for blocks in pages.values() for b in blocks for p in b['parts'].values() for key, _ in p['cites']}
    unused = sorted(set(refs) - used)
    if unused:
        print('references not cited:', ', '.join(unused))
    print('built', len(pages), 'pages,', sum(1 for bs in pages.values() for b in bs if not b['id'].startswith('_')), 'instruments')


if __name__ == '__main__':
    main()
