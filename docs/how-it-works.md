# How it works

```
feed ──► builder ──► SQLite (tags, names, vectors, settings) ──► Qdrant
                                                                   │
store page ──► /s/<key>.js ──► panel ──► /live, /smart ──► server ─┘──► model
```

| File | What it does |
|---|---|
| `src/builder.mjs`, `src/build.mjs` | Load the feeds and bring the indexes up to date; only what changed is written |
| `src/engine.mjs`, `src/text.mjs`, `src/query.mjs` | The search itself: words, limits, candidates, their order |
| `src/server.mjs`, `src/handler.mjs` | The routes. `/live` answers by words, `/smart` with the model |
| `src/guard.mjs`, `src/journal.mjs`, `src/watch.mjs` | Notice a failure, pause a store and bring it back |
| `store/panel.mjs` | The panel. One file without a build, in a shadow root, so the store's styles do not touch it |
| `src/db.mjs`, `src/feed.mjs`, `src/cli.mjs` | The database, the feed reader, the commands |

A new index is checked before it is used: at least 95 % of a sample of products must be found by their own names, otherwise the store gets its own search back. A feed that suddenly lost more than a fifth of its products does not replace the index.

The models are named in `src/engine.mjs` (picking) and `src/build.mjs` (photos and the dictionary). `MODELS_URL` points to another service with the same API as OpenRouter.

## Another language

Change these places: the letters, stop words and word endings in `src/text.mjs`; the limits and years in `src/query.mjs`; the prompts in `src/engine.mjs` and `src/build.mjs`; the letters allowed in the dictionary in `src/build.mjs`; `TEXTS` and the number format in `store/panel.mjs`. Pull requests that make this a setting are welcome.


## Tests

```sh
npm test
```
