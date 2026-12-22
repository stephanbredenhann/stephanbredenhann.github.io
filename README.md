# stephanbredenhann.dev

Personal site of Stephan Bredenhann: CV, projects, a few browser tools and a blog, with its own admin and statistics.

**Live:** <https://stephanbredenhann.dev>

## What is in here

The pages are hand-written HTML, CSS and JavaScript with no build step. A small Node server sends them out, adds the
blog, and keeps everything in one SQLite file. There is no framework and there are three dependencies: `marked`
(Markdown), `highlight.js` (code in posts) and `@resvg/resvg-js` (share images).

- **The hero is the real sky over Pretoria.** 1 627 stars, the Moon and the planets, worked out in the browser for the
  current minute. The south celestial pole sits behind the name, so everything turns around it. Drag to look around;
  scrolling moves time forward. A test checks it against NASA JPL Horizons.
- **Every blog post carries the sky of the minute it was published**, on the page and in its share image.
- **Statistics without cookies or third parties.** What is recorded is described at `/privacy`.

```
public/           everything visitors can fetch, including the tools (timetable, radar, bg-remover, qr-maker, benchmark)
  assets/astro.js   sky calculations, shared by browser and server
  assets/sky.js     the hero
  assets/pulse.js   the page statistics script
server/
  index.mjs         routes
  analytics.mjs     stores what pulse.js and the server log report
  reports.mjs       turns that into the dashboard
  blog.mjs          posts, publishing rules, Markdown
  views.mjs         public pages, meta tags, structured data, feed, sitemap
  tools.mjs         titles and descriptions for the tools, added to their pages on the way out
  admin.mjs         login and the JSON behind the admin; admin-ui/ is its front end
deploy/           compose file, Caddy block, deploy and backup scripts
```

## Running it

Needs Node 24 or newer.

```bash
npm install
npm run demo     # http://localhost:8090 with sample posts and invented visitors. Admin password: demo-demo-demo
npm test
```

For real, empty data: put `ADMIN_PASSWORD=...` (12 characters or more) in `.env` and run `npm run dev`.
Everything is stored in `data/`, which is not in git.

## Moving it to the VPS

GitHub Pages serves the root of `main`. On this layout the site lives in `public/`, so **merge to `main` only after the
domain points at the VPS**, otherwise the live site breaks. The VPS can run this branch until then.

1. On the VPS, clone the repo next to the Caddy stack and check out the branch.
2. `cp deploy/.env.example deploy/.env` and set `ADMIN_PASSWORD`. For a second factor, run `npm run totp` on your own
   machine and paste the secret in. To try it first, set `SITE_HOST` to a staging subdomain.
3. Add `deploy/Caddyfile.snippet` to the Caddyfile (with the staging name, if you use one) and reload Caddy.
4. `./deploy/deploy.sh --force`
5. Look around, then point the domain's `A` and `AAAA` records at the VPS. Lower their TTL to 300 a day earlier.
6. In the GitHub repo settings, remove the custom domain and switch Pages off. Then merge.
7. In Google Search Console, submit `/sitemap.xml` again. The verification file is still served.
8. Add the nightly backup from `deploy/backup.sh` to cron, and copy the files off the server now and then.

To restore: stop the container, unpack a backup into the `website_data` volume and rename `snapshot.db` to `site.db`.

## Credits and licence

Star data and constellation lines come from [d3-celestial](https://github.com/ofrohn/d3-celestial) (BSD 3-Clause); see
`public/assets/LICENSES.txt`. Source code is free to learn from. The CV content, personal details and write-ups are not
for reuse.
