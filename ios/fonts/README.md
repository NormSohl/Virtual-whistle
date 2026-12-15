# Fonts built into the iPad app

The play page loads Archivo Narrow and IBM Plex Mono from Google Fonts. The app has no network guarantee, so
`ios/sync.py` replaces those links in its copy of the page with these files, inlined as `@font-face` data.

- `ArchivoNarrow-latin.woff2`: Archivo Narrow, variable weight 400 to 700, latin subset (Google Fonts v35).
- `IBMPlexMono-400-latin.woff2`, `IBMPlexMono-500-latin.woff2`: IBM Plex Mono, latin subset (Google Fonts v23).

Both are under the SIL Open Font License 1.1: `OFL-ArchivoNarrow.txt`, `OFL-IBMPlexMono.txt`.
