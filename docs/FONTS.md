# Production fonts

Last reviewed: 2026-12-08

ECL serves its production fonts from its own Next.js deployment. Browser
navigation must not depend on Google Fonts or another font CDN, because those
hosts may be slow or unavailable for the site's China-based audience.

## Bundled families

| Family | Use | Source package | Version | License |
| --- | --- | --- | --- | --- |
| Geist Variable | Default application sans-serif, weights 100-900 | `@fontsource-variable/geist` | 5.3.1 | SIL Open Font License 1.1 |
| Poppins | Hub surfaces, weights 400/500/600/700/800 | `@fontsource/poppins` | 5.3.1 | SIL Open Font License 1.1 |
| Anton | Public display headings, weight 400 | `@fontsource/anton` | 5.3.1 | SIL Open Font License 1.1 |
| Great Vibes | Team captain signatures, weight 400 | `@fontsource/great-vibes` | 5.3.1 | SIL Open Font License 1.1 |

The package lock records the exact package archives and integrity hashes. Each
installed package includes its upstream `LICENSE` file; Fontsource publishes
the corresponding project and font metadata at <https://fontsource.org/>.

`app/fonts.css` deliberately references only the Latin WOFF2 files used by the
English-first site. Names or content containing other scripts continue through
the existing system-font fallbacks. `font-display: swap` keeps text visible
while a local font asset loads.

The previous Google stylesheet also requested Teko 600/700, but no current
route or component used that family. It was removed as an unused declaration
rather than bundled as dead production weight.

## Maintenance

- Keep font packages pinned to exact reviewed versions.
- Preserve the font-family names and weights used by route CSS when replacing
  an asset.
- Run `npm test`, `npm run build`, and a browser network audit of representative
  public and Hub routes after a font change.
- Confirm that rendered HTML, stylesheets, and browser requests contain no
  `fonts.googleapis.com`, `fonts.gstatic.com`, or `next/font/google` dependency.
- Review the bundled license before upgrading or adding a family.
