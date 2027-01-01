#!/usr/bin/env python3
"""Writes the instrument sections of the sohl.com pages from docs/instruments/.

Usage: python3 -I tools/instruments/build-page-text.py <sohl-com folder>
Safe to run again: it replaces what it wrote before (between vw-text markers).
"""
import pathlib
import re
import sys

SOURCE = pathlib.Path(__file__).resolve().parents[2] / 'docs' / 'instruments'
SECTIONS = {'How to play': 'how', 'Differences from the real instrument': 'differs', 'Sources': 'sources'}
PAGE_SECTIONS = {'Differences that apply to all': 'differs', 'Sources for the page': 'sources'}


def read(path):
    """A file's front matter and its ## sections, with notes in <!-- --> left out."""
    text = re.sub(r'<!--.*?-->', '', path.read_text().replace('\r\n', '\n'), flags=re.S)
    m = re.match(r'\s*---\n(.*?)\n---\n', text, re.S)
    if not m:
        sys.exit(f'{path.name}: the block between --- lines at the top is missing')
    meta = dict((k.strip(), v.strip()) for k, _, v in (line.partition(':') for line in m.group(1).split('\n')))
    parts = re.split(r'^## +(.+?)[ \t]*$', text[m.end():], flags=re.M)
    return meta, {parts[i]: parts[i + 1].strip() for i in range(1, len(parts), 2)}


def references():
    parts = re.split(r'^## +(\S+)[ \t]*$', (SOURCE / 'references.md').read_text().replace('\r\n', '\n'), flags=re.M)
    refs = {}
    for i in range(1, len(parts), 2):
        if parts[i] in refs:
            sys.exit('reference written twice: ' + parts[i])
        refs[parts[i]] = ' '.join(parts[i + 1].split())
    return refs


def sections(path, allowed, refs, used):
    meta, found = read(path)
    out = {}
    for title, body in found.items():
        if title not in allowed:
            sys.exit(f'{path.name}: unknown heading "{title}"')
        def cite(m):
            if m.group(2) not in refs:
                sys.exit(f'{path.name}: unknown reference {m.group(2)}')
            used.add(m.group(2))
            return f'- **{m.group(1)}:** {refs[m.group(2)]}'
        body = re.sub(r'^- (.+?): \[@([\w-]+)\][ \t]*$', cite, body, flags=re.M)
        if body:
            out[allowed[title]] = body
    return meta, out


def wrap(ident, inner):
    return f'<!-- vw-text:{ident} -->\n{inner}\n<!-- /vw-text -->\n\n'


def details(title, inner):
    return f'<details>\n<summary>{title}</summary>\n\n{inner}\n\n</details>'


def heading_span(text, heading):
    m = re.search(r'^## ' + re.escape(heading) + r'[ \t]*$', text, re.M)
    if not m:
        sys.exit('heading not found on the web page: ' + heading)
    n = re.search(r'^## ', text[m.end():], re.M)
    return m.start(), m.end() + n.start() if n else len(text)


def build(page_path, shared, instruments):
    text = page_path.read_text()
    text = re.sub(r'<!-- vw-text:[\w-]+ -->\n.*?<!-- /vw-text -->\n\n?', '', text, flags=re.S)
    for ident, heading, parts in instruments:
        inner = '\n\n'.join(details(title, parts[key]) for title, key in SECTIONS.items() if key in parts)
        if inner:
            _, end = heading_span(text, heading)
            text = text[:end].rstrip() + '\n\n' + wrap(ident, inner) + text[end:]
    if 'differs' in shared:
        start = min(heading_span(text, heading)[0] for _, heading, _ in instruments)
        text = text[:start] + wrap('all', details('Differences that apply to all of these', shared['differs'])) + text[start:]
    if 'sources' in shared:
        block = wrap('page-sources', shared['sources'])
        if re.search(r'^## Sources[ \t]*$', text, re.M):
            start, end = heading_span(text, 'Sources')
            text = text[:start] + '## Sources\n\n' + block + text[end:]
        else:
            text = text.rstrip() + '\n\n## Sources\n\n' + block
    page_path.write_text(text.rstrip() + '\n')


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    site = pathlib.Path(sys.argv[1])
    refs, used, pages = references(), set(), {}
    for path in sorted((SOURCE / 'pages').glob('*.md')):
        meta, parts = sections(path, PAGE_SECTIONS, refs, used)
        pages[meta['page']] = (parts, [])
    for path in sorted(SOURCE.glob('*.md')):
        if path.name.startswith('_') or path.name in ('README.md', 'references.md'):
            continue
        meta, parts = sections(path, SECTIONS, refs, used)
        if meta.get('page') not in pages:
            sys.exit(f'{path.name}: no file for page "{meta.get("page")}" in the pages folder')
        pages[meta['page']][1].append((path.stem, meta['heading'], parts))
    for page, (shared, instruments) in pages.items():
        build(site / 'content/posts' / f'playing-virtual-woodwind-{page}.md', shared, instruments)
    unused = sorted(set(refs) - used)
    if unused:
        print('references not cited:', ', '.join(unused))
    print('built', len(pages), 'pages,', sum(len(i) for _, i in pages.values()), 'instruments')


if __name__ == '__main__':
    main()
