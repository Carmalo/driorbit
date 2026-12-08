# driorbit

Hub for all of drigo's sites, as a 3D planet. Live at driorbit.com.

- `src/` – planet, rocket and UI code (three.js)
- `site/` – the built site that goes live
- `.cpanel.yml` – tells cPanel to copy `site/` into public_html (site folders are left alone)

Rebuild after editing `src/`: `npm install && npm run build`
