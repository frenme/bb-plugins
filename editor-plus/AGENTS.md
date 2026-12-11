# Editor Plus

A copy of bb's built-in File Editor (`plugins/monaco-editor` in get-bb/bb) with a few additions. Keep the copy close to upstream so updates are easy to merge.

## Additions

- `app.tsx`: Cmd+D duplicates the line, Cmd+L quotes the selection into the active composer (`experimental_appendQuoteToDraft`). New shortcuts go next to Cmd+S as `editor.addCommand`.
- `lib/line-blame.ts`: the blame on the cursor line, drawn as a CSS `::after` so it never moves the cursor or catches clicks.
- `server.ts`: the `blame` RPC runs `git blame --porcelain` for one line; anything that fails returns null.
- `lib/languages.ts`: Markdown and HTML are claimed too; Dockerfile is matched by name without the newer SDK filename API.

## Rules

- `components/ui/`, `lib/utils.ts`, `lib/ime-keyboard.ts`, `lib/shared-resize-observer.ts`: vendored from bb, do not edit by hand.
- The Monaco bundle is built on first use by `scripts/stage-assets.mjs`, so `esbuild` and `monaco-editor` stay in `dependencies`.
- Run `npx tsc` and `bb plugin build .` before a commit.
