# Instrument text

The words for each instrument's **How to play**, **Differences from the real instrument** and **Sources**.
The sohl.com pages, the web app and the iPad app are all built from these files. Saving here changes nothing in any
of them by itself.

- One file per instrument, all laid out the same. The file name matches the instrument's card in the app.
- `_template.md`: copy it for a new instrument.
- `references.md`: every reference, written once. An instrument file cites one as `[@name]`.
- `pages/`: the text a whole family shares on its web page.

## Editing

Open a file on github.com, tap the pencil, change the words, then tap **Commit changes**.
Keep the top block between the `---` lines and the `##` headings as they are.

The app and the web app show each section whole, as the sohl.com pages do.

New material can be roughed out as a summary anywhere and then fitted into this layout.

## Building the pages

    python3 -I tools/instruments/build-page-text.py <sohl-com folder>

The web app and the iPad app:

    python3 web/build.py && python3 ios/sync.py
