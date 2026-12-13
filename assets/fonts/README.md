# Hosted fonts

A short curated list of self-hosted fonts a brand can turn on (`fonts.hosted` in the brand pack, see docs/11-theming.md).
Latin subset, regular (400) and bold (700) only, WOFF2, from Fontsource (https://fontsource.org). 400 is body text.
700 is bold, and it is the nearest face for headings, which are set heavier than 700. A third weight or an italic
file is not included: it would download on every page that names the family, and the theme does not ask for those
as separate faces. All are under the SIL Open Font License 1.1; each family's licence is next to its files.
`npm run fonts` turns these files into `server/services/fonts-data.ts`, so the server and published sites never
load fonts from a third party. A site may name three families. More than two warns. A fourth is refused.
