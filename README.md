# stephanbredenhann.dev

Personal site of Stephan Bredenhann: CV, projects, a few browser tools and a blog, with its own admin and statistics.

**Live:** <https://stephanbredenhann.dev>

## What is in here

ASP.NET Core 10 (minimal API, EF Core), React with TypeScript, and Postgres.

Visitors and search engines get plain HTML from .NET, so pages are complete before any script runs. React runs the
admin.

- **One figure made of 8 865 characters.** It arrives as a flat page of text, rises into a portrait, and turns into
  something else for every project you scroll to. Drawn with three.js. Without WebGL, or with reduced motion switched
  on, the page works just the same.
- **The portrait is in the share image of every post**, next to its title.
- **The site of [Heli Sim](https://github.com/stephanbredenhann/heli-sim)** at `/heli-sim/`, with its own look. For a new release, change the version and files at the bottom of `HeliPage.razor`.
- **The site of [Wing Profiler](https://github.com/stephanbredenhann/wing-profiler)** at `/wing-profiler/`, in the look of the app, with its wind tunnel running in the page. A new release goes in `WingPage.razor`.
- **A DNS lookup** at `/dns/`: every record of a domain, and its subdomains from public certificate logs.
- **Access requests** for the private projects, stored and then mailed through Resend.
- **Character art in posts.** The admin turns a photo into a figure like the portrait, in the browser. How that works:
  [tools/character-art](tools/character-art/README.md).
- **Graphs in posts.** Lines, bars, points and tables from numbers pasted out of a spreadsheet, drawn by the server
  (`Graph.cs`). In the text they are a block:

      ```graph line
      title: Visitors
      unit: %

      Month, Phones, Computers
      Jan, 40, 60
      Feb, 45, 55
      ```
- **Statistics without cookies or third parties.** What is recorded is described at `/privacy`.

```
src/Site.Api/       the server
  Program.cs          startup, headers, static files
  PublicApi.cs        public pages, feed, sitemap, share images; Pages/ holds their HTML
  AdminApi.cs         login and the JSON behind the admin
  Content.cs          the text of the CV and projects
  Head.cs             titles, descriptions, structured data
  Posts.cs            publishing rules; PostMarkdown.cs turns Markdown into HTML
  Dns.cs              the DNS lookup; Subdomains.cs searches the certificate logs
  Access.cs           requests to see private code
  RoadFund.cs         reads how much the paving project has raised
  Analytics.cs        stores visits; Reports.cs turns them into the dashboard
src/Site.Web/       everything that runs in the browser, built by Vite into Site.Api/wwwroot
  src/wing/           the Wing Profiler page: wind tunnel, airfoil library, cutting replay
  src/heli/           the Heli Sim page: its style, the helicopter you can fly
  src/figure/         the figure; shapes.ts has the shapes, face.bin the portrait (shared with the server),
                      elephant.bin the elephant
  src/art/            character art for posts: photo to grid, and the grid on the page
  src/pulse.ts        page statistics
  src/admin/          the React admin
  public/             files served as they are, including the tools (timetable, radar, bg-remover, qr-maker, benchmark)
tools/character-art/  how the portrait and the elephant were made
tests/Site.Tests/   server tests, each class against its own site and database
deploy/             compose file, Caddy block, deploy, backup and restore scripts
```

## Running it

Needs the .NET 10 SDK, Node 24 and Docker (or Podman).

```bash
docker compose up -d                              # Postgres on port 5434
npm --prefix src/Site.Web ci
npm --prefix src/Site.Web run build
dotnet run --project src/Site.Api -- demo         # http://localhost:8090, admin password: demo-demo-demo
```

The demo has sample posts and invented visitors, and starts afresh every time. For real, empty data leave out `-- demo`
and set `ADMIN_PASSWORD`. While working on the browser files, `npm --prefix src/Site.Web run dev` rebuilds on every save.

```bash
dotnet test --project tests/Site.Tests            # needs the Postgres above and a built Site.Web
npm --prefix src/Site.Web test
dotnet tool restore && dotnet ef migrations add Name --project src/Site.Api   # after changing Data.cs
```

## Moving it to the VPS

GitHub Pages serves the root of `main`, and the site no longer lives there. So **merge to `main` only after the domain
points at the VPS**, otherwise the live site breaks. The VPS can run this branch until then.

The image is built on your own computer and sent over ssh, so the VPS needs neither the code nor the memory for a build.

1. On the VPS, create `~/website/deploy/.env` from `deploy/.env.example` and fill it in. The file explains each setting.
2. Here, run `./deploy/deploy.sh <ssh host>`. The same command deploys every later change. The DNS lookup asks 1.1.1.1
   and 8.8.8.8, so port 53 has to be open outwards.
3. Point the domain at the VPS: one `A` record for the domain, and `www` as a `CNAME` to the domain. No `AAAA` records.
4. On the VPS, run `~/website/deploy/go-live.sh`. It checks the DNS records, adds `deploy/Caddyfile.snippet` to Caddy and
   waits for the certificates.
5. Merge. Leave GitHub Pages and its custom domain switched on, and keep `CNAME`: GitHub then forwards the old
   `stephanbredenhann.github.io` address here for good, and links to it keep counting for this site in Google.
6. In Google Search Console, submit `/sitemap.xml` again. The verification file is still served.
7. Add the nightly backup from `deploy/backup.sh` to cron, and copy the files off the server now and then.

`deploy/restore.sh` puts a backup back.

## Credits and licence

Fonts and three.js: see `src/Site.Web/public/licenses.txt`. Source code is free to learn from. The portrait,
the CV content, personal details and write-ups are not for reuse.
