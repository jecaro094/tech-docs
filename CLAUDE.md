# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Markdown documentation viewer **and editor** built on Astro 5, published at
**https://jecaro094.github.io/tech-docs**. The `.md` docs live under `docs/` in
this repo (`DOCS_DIR=./docs`). The Markdown pipeline and the editor itself were
extracted to the standalone package
**[`@jecaro/md-editor`](https://github.com/jecaro094/md-editor)** and are
consumed here as a git dependency pinned to a tag
(`github:jecaro094/md-editor#v0.4.0` in `package.json`). See `PLAN.md` for the
viewer/editor roadmap (Fases 0–3) and the extraction roadmap (Fases E0–E5), both
implemented, and `PLAN-CI-CD.md` for the GitHub Pages deployment.

## Setup

1. `npm install` (pulls `@jecaro/md-editor` from GitHub at its pinned tag; its
   `prepare` script builds its `dist/` on install).
2. Copy `.env.example` to `.env` — `DOCS_DIR=./docs` works out of the box.
   `content.config.ts` **throws** if `DOCS_DIR` is unset — there is no in-repo
   fallback.
3. `npm run dev` — served at `http://localhost:4321/tech-docs` (see `base` in
   Deployment below).

### Iterating on `@jecaro/md-editor` locally

To hack on the editor package against this repo, `npm link` it instead of the
tagged tarball:

```sh
# in the md-editor checkout
npm install && npm run build && npm link
# back here
npm link @jecaro/md-editor
```

`npm run dev` in the package rebuilds `dist/` on change. Undo with
`npm unlink @jecaro/md-editor && npm install`. To ship a change, cut a new tag in
`md-editor` and bump the `#v0.x.y` ref in `package.json` here.

## Commands

- `npm run dev` — start the dev server (http://localhost:4321)
- `npm run build` — build to `dist/`
- `npm run preview` — serve the built site locally
- `npm run astro -- <cmd>` — any Astro CLI subcommand (e.g. `npm run astro -- sync`
  to regenerate `astro:content` types after editing the collection schema)

There is no test runner, linter, or formatter configured. TypeScript is
`astro/tsconfigs/strict`; `@astrojs/check` is not installed, so `npm run build` is
the practical type gate.

## Architecture

`output: 'static'` with the `@astrojs/node` adapter (`standalone`). Doc pages are
prerendered to plain HTML under `dist/client/`; the adapter only exists so the
editor's on-demand routes (`/api/preview`, `/api/save`, `/editor/**`) can opt out
of prerendering (`export const prerender = false`). Every one of those routes
also guards on `EDITOR_ENABLED` (see "The editor switch" below) and returns
404/403 otherwise.

### How a doc page is composed

- **Content**: `content.config.ts` defines one collection, `techDocs`, loaded via
  `glob({ pattern: '**/*.md', base: process.env.DOCS_DIR })`. The schema is
  deliberately lax — `z.object({ title, tagline }).passthrough()` — so a doc is
  just Markdown with optional `title`/`tagline` frontmatter. Those two fields feed
  the index cards, `<title>` and meta description; nothing else is read.
- **Route**: `src/pages/[...slug].astro` is the single dynamic page.
  `getStaticPaths()` maps every collection entry to `params.slug = doc.id`, and
  the body renders as `<article class="doc"><Content /></article>`.
- **Section pages**: `src/pages/[section].astro` lists one top-level folder
  (`/projects`, `/settings`); it is the target of the breadcrumb, and prev/next
  stay within that folder.
- **Index**: `src/pages/index.astro` lists the collection and links to
  `withBase(doc.id)` (see `src/lib/url.ts`). Dropping a `.md` file into
  `DOCS_DIR` makes it appear — no code changes.

### Markdown pipeline — `@jecaro/md-editor/markdown`

The pipeline no longer lives in this repo. It ships from the package's
`/markdown` subpath — a DOM-free, CodeMirror-free entrypoint, so importing it
does not drag the editor into the build. It is the single source of truth for
Markdown → HTML, so the published page and the editor preview can never diverge.

- `astro.config.mjs` imports `remarkPlugins`, `rehypePlugins` and `shikiTheme`
  from it and feeds them to `markdown.*` (Astro's built-in Shiki is pinned to the
  same `shikiTheme`).
- `src/pages/api/preview.ts` and `src/pages/editor/[...slug].astro` import
  `renderMarkdown()` (compile a body to HTML) and `splitFrontmatter()` (strip the
  YAML block identically).

What the pipeline does — admonitions (`:::note` / `:::info` / `:::tip` /
`:::warning` / `:::danger` → `<aside class="admonition admonition-<kind>">`, with
`:::warning[Heads up]` overriding the title) and the `<figure class="expressive-code">`
code frame with its copy button — is documented in the package. The copy button
is wired by a `<script>` in `[...slug].astro` on the published page; the editor
preview wires its own inside `mountEditor`.

### The editor switch (`ENABLE_EDITOR`)

`src/lib/editor-enabled.ts` exports `EDITOR_ENABLED = ENABLE_EDITOR ||
import.meta.env.DEV` (`ENABLE_EDITOR` is declared via `envField.boolean` in
`astro.config.mjs`, default `false`). It replaces every bare
`import.meta.env.DEV` check that used to gate the editor, so the editor is on
under `npm run dev` with zero configuration, and stays off in any build unless
`ENABLE_EDITOR=true` is set explicitly. The GitHub Pages workflow never sets it,
so the published site is read-only regardless of how it's built — this is
belt-and-suspenders on top of the fact that Pages serves the static
`dist/client` output and never runs `/api/save` at all.

### The editor

Reached from the **Edit** link `Layout.astro` adds to a doc page's header when
`EDITOR_ENABLED` (driven by the `editSlug` prop from `[...slug].astro`). The
editor UI — CodeMirror 6, the inline / split / source modes, dirty tracking,
toasts, the top bar, the `/` slash menu, `:::` completions — all lives in
`@jecaro/md-editor`'s `mountEditor()`. This repo keeps only the host and the
security boundary:

- **`src/pages/editor/[...slug].astro`** (`prerender = false`): guards on
  `EDITOR_ENABLED` (404 otherwise), reads the raw `.md` from `DOCS_DIR` via
  `resolveDocPath()` + `fs`, server-renders the first preview with
  `renderMarkdown()` (passed to `mountEditor` as `initialPreviewHtml` for a
  flash-free first paint), then ships a `<script>` that calls `mountEditor(app, {
  value, mode: 'inline', renderer: remoteRenderer(`${base}api/preview`), onSave:
  httpSave(`${base}api/save`, { extra: { slug } }), … })` (`base` is
  `import.meta.env.BASE_URL`, so the calls stay under `/tech-docs/` wherever the
  site is served from). `resolveDocPath`, the editor guard and every disk access
  stay here — the package never touches the filesystem.
- **`src/pages/api/preview.ts`** (`prerender = false`): two request shapes.
  `POST { content }` → `splitFrontmatter` → validate the YAML with `js-yaml` (422
  on failure) → `renderMarkdown(body)` → `{ html }` (split mode, ~200 ms
  debounce, stale responses dropped by a sequence counter). `POST { blocks:
  string[] }` → each fragment compiled independently → `{ htmls: string[] }`
  (inline mode renders its block widgets in one round-trip).
- **`src/pages/api/save.ts`** (`prerender = false`): `POST { slug, content }`.
  Guards in order — 403 unless `EDITOR_ENABLED`; `resolveDocPath()` (rejects
  `..`, absolute, non-`.md`); 404 if the target does not already exist (the
  editor only edits, never creates); 422 on invalid frontmatter YAML — then
  `fs.writeFile`. After a successful save the Content Layer's `DOCS_DIR` watch
  is expected to HMR the published page; the preview pane is already current.
- **`src/lib/docs.ts`** — `resolveDocPath()` and `DocPathError`, the path-safety
  boundary shared by the edit page and `/api/save`.
- **`src/lib/url.ts`** — `withBase()`, prefixing an absolute site path with
  `base` (`/tech-docs`). Every hand-written `href`/`src` in an `.astro` file goes
  through it; Astro does not prefix those on its own, only bundled assets.

### Shell and styling

- `src/layouts/Layout.astro` wraps the index and doc pages (`<html lang="en">`):
  head, header (with the Edit link, shown only when `EDITOR_ENABLED`), footer,
  hash-scroll script. The edit page is standalone and imports the stylesheets it
  needs directly.
- **In this repo**: `global.css` — reset, dark-theme tokens, typography, the
  `.expressive-code` frame. `landing.css` — index hero + card grid. `project.css`
  — the `.section` block used by the index, and inline `<code>` outside a doc.
  `content.css` — now just site chrome (`.doc-back`); the `.doc` prose and
  admonition styles moved to the package.
- **From `@jecaro/md-editor`**: `styles/doc.css` — everything scoped under `.doc`
  (prose + admonition colours, keyed off `--fg` etc. with fallbacks so it also
  works standalone; here it inherits `global.css`'s tokens). Imported by
  `Layout.astro` for the published page and by `edit.astro` for the preview.
  `styles/editor.css` — the editor chrome, top bar and toast stack.
  `styles/inline.css` — inline-mode syntax marks and block widgets. The last two
  are imported only by `edit.astro`.

## Design layer (search, sections, doc meta)

- **Search**: `npm run build` runs `pagefind --site dist/client` after Astro, indexing only
  `[data-pagefind-body]` (the doc `<article>`). `SearchModal.astro` lazy-loads
  `/tech-docs/pagefind/pagefind.js`; it does **not** work under `astro dev` (no index) — use
  `npm run build && npm run preview`. Shortcuts: `/` and `⌘K`/`Ctrl K`.
- **Sections**: `src/lib/sections.ts` maps top-level folder → colour + icon (edit there).
- **Doc meta**: `src/lib/doc-meta.ts` — "Updated" date from `git log` (mtime fallback for
  untracked docs) and reading time. CI checkouts use `fetch-depth: 0` so dates are real.
- **Tags**: optional `tags: [a, b]` frontmatter renders chips on the landing and filters it.
- `src/styles/design.css` is the last-loaded refinement layer over the package's `.doc` prose.

## Diagrams (archify)

The diagrams in the published docs are static images generated with
[archify](https://github.com/tt-a1i/archify), one dark and one light WebP each,
in `public/docs/diagrams/`. Their source is `diagrams/<name>.json`; edit that and
run `node diagrams/build.mjs [name]` (needs an archify checkout at `../archify`,
or `ARCHIFY_DIR`). The build and CI never run it, so commit the images.

A doc embeds a pair with the same markup the Mermaid pipeline emits, which gives
it the card, theme toggle and zoom:

```html
<div class="mermaid"><img class="mermaid-img mermaid-img-dark" src="/tech-docs/docs/diagrams/NAME-dark.webp" alt="…" /><img class="mermaid-img mermaid-img-light" src="/tech-docs/docs/diagrams/NAME-light.webp" alt="…" /></div>
```

Images scale to the content column, so keep the canvas under ~900px wide and
sequence labels around 20 characters, or text becomes unreadable or covers
lifelines. ```` ```mermaid ```` fences still work for other docs.

## Doc images

Referenced by absolute URL, **including the `/tech-docs` base**, and served from
`public/docs/` — e.g. `![logo](/tech-docs/docs/PokeAPI.webp)`. They live in
`public/docs/`, a different directory from the Markdown source `docs/`
(`DOCS_DIR`) despite the shared name — one is committed static assets, the other
is content read by the Content Layer.

A rehype plugin that auto-prefixed `src="/…"` with `BASE_URL` was considered and
rejected: the editor preview compiles through `renderMarkdown()` from
`@jecaro/md-editor/markdown` directly, bypassing `astro.config.mjs`'s
`markdown.rehypePlugins`, so the preview and the published page would diverge —
exactly what this pipeline is built to avoid. The base is baked into the
Markdown source instead; changing `base` means updating these paths by hand.

## Deployment

`.github/workflows/deploy.yml` publishes to GitHub Pages at
`https://jecaro094.github.io/tech-docs`, mirroring `Src/github/portfolio`'s
pipeline:

- A push to `main` runs `ci` only — `npm run build`, no publish.
- A `v*` tag (or `workflow_dispatch`) runs `build` → `deploy` → `release`:
  builds with `DOCS_DIR=./docs`, uploads `dist/client` as the Pages artifact,
  deploys it, then cuts a GitHub Release with auto-generated notes.
- `ENABLE_EDITOR` is read from the repo variable of the same name (falls back to
  `false`); the workflow never sets it, so the deployed site never carries the
  editor.

`astro.config.mjs` sets `site: 'https://jecaro094.github.io'` and
`base: '/tech-docs'` — `base` applies under `astro dev` too, so a stray
unprefixed link breaks locally instead of only in production. See
`PLAN-CI-CD.md` for the full rationale and one-time GitHub setup (Pages source,
environment rules).

## Notes

- `dist/` is git-ignored and no build output is committed.
- Adding a new doc = one `.md` file in `docs/`, committed like any other file.
  No `.astro` file to copy.
- Deleting or renaming a doc is a filesystem operation in `DOCS_DIR`; the editor
  deliberately has no create/delete UI.
- `npm run build` still emits the editor's client chunk (`_...slug_.astro_…`
  under `dist/client/_astro/`, ~650 kB — CodeMirror + the inline pipeline, now
  pulled in transitively via `@jecaro/md-editor`) even when `ENABLE_EDITOR` is
  `false` and the editor route 404s. It is dead weight on disk, never
  referenced by a served page. Left as-is: Astro bundles a page's `<script>`
  regardless of the route's runtime guard, and the alternative (splitting the
  editor into a route that only exists under `astro dev`) is not worth the
  indirection for a file nobody serves.
