# Smart shop search

A smart search panel for any online store. It is added with one script line, takes over the store's own search field, and shows products while the buyer types.

- **Finds what the buyer meant.** Typos, word forms, a wrong keyboard layout (`zkbyrf` → `ялинка`), transliteration, synonyms, Russian words for Ukrainian products.
- **Sees the photos.** A model describes each product's photo once, so a product is found by what is on the picture and not only by its title.
- **Understands limits.** "up to 50 UAH", "at least 10 cm" and an article number are read by plain rules, without a model.
- **An AI picks the answer.** Instant results come from words alone; then a fast language model picks the exact and the similar products out of 40 candidates.
- **Never leaves a store without search.** When the service fails, is late, or prices were not confirmed for 36 hours, the store's own search comes back by itself.
- **Keeps no queries.** What buyers type is not written to a database or a log. It is sent to the model provider to get an answer.

> **Languages.** The search is made for stores in **Ukrainian** with buyers who type in Ukrainian or Russian: the word rules, the prompts and the texts of the panel are in these languages. See [Another language](#another-language).

## Try it

You need Node.js 22.18 or newer and Docker.

```sh
npm install
docker run -d --rm -p 127.0.0.1:6333:6333 qdrant/qdrant:v1.21.0
npm run demo
```

The demo opens a small shop on `http://localhost:8090` and prints a link with the smart search in it. Without a key a stand-in answers instead of the models: it shows how everything works, but knows no meaning. Put `OPENROUTER_API_KEY` into `.env` to try the real models on the 12 demo products.

## Run it for a store

You need a server with Docker, an address with https for the service, an [OpenRouter](https://openrouter.ai) key, and a product feed of the store in the Google / Meta format (XML, CSV or TSV).

**1. Start the service**

```sh
cp .env.example .env    # fill it in
docker compose up -d --build
```

The service listens on `127.0.0.1:8080`. Put a reverse proxy with https in front of it. For example, a whole Caddyfile:

```
search.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

Use exactly one proxy: limits per visitor read the last address of `X-Forwarded-For`.

**2. Connect the store.** Copy [`examples/store.json`](examples/store.json) to `stores/my-shop.json` and fill it in.

```sh
docker compose run --rm build node src/cli.mjs connect stores/my-shop.json
```

It prints the line to put into every page of the store. The index is built by itself within a minute or more, depending on the number of products; `list` shows when it is ready. While the store is off, the line changes nothing for buyers.

| Field | Meaning |
|---|---|
| `key` | The store's public name in the service, 8 to 64 letters, digits, `_`, `-` |
| `origin` | The address of the store. The search answers only there, and every product of the feed must lead there |
| `feed` | The address of the feed. Needs `id`, `title`, `link`, `image_link`, `price`, `availability`; `sale_price` and `product_type` are used when given |
| `everyMinutes` | How often to load the feed, 5 to 1440, by default 60 |
| `about` | What the store sells. It goes into the prompts, in Ukrainian, in the genitive: "магазин … *форм для пряників*" |
| `synonyms` | Groups of words that mean the same in this store |
| `phrases` | Pairs: what buyers type, what the products say |
| `imageSize` | Only for stores on Horoshop: a smaller copy of the photos, for example `300x300l80mc0` |

**3. Publish the panel.** Copy [`examples/config.json`](examples/config.json), set the selectors of the store's search field, its header and the search button of its phone version, the colours and the categories.

```sh
docker compose run --rm build node src/cli.mjs publish my-shop-0001 stores/my-shop-config.json
```

It prints a link that shows the panel only to you, for 24 hours. Check it on a computer and a phone.

**4. Switch it on**

```sh
docker compose run --rm build node src/cli.mjs live my-shop-0001
```

Other commands: `off`, `link`, `limit`, `report`, `list`, `remove`. Run `src/cli.mjs` without a command to see them all. A change reaches the store within half a minute.

### A model of your own for the queries

`docker compose --profile vectors up -d` also starts a small service that turns queries into vectors on your server (bge-m3, about 600 MB to download, about 2 GB of memory). It answers sooner than OpenRouter, and OpenRouter stays as the spare.

### What it costs

Photos are described once per product, and again only when the title or the photo changes. A new smart query costs one short request to a model; the same query on the same day is answered from memory. Limits in the code: 5 USD for the first index of a store and 0.20 USD for each later one (`src/builder.mjs`), and 3 000 paid searches a day per store (`limit`). Set a limit on your OpenRouter key as well.

### Copies

Everything that was paid for is in one SQLite file, `/data/search.db` in the volume `data`. The index in Qdrant is built from it again when it is lost.

## How it works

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

### Another language

Change these places: the letters, stop words and word endings in `src/text.mjs`; the limits and years in `src/query.mjs`; the prompts in `src/engine.mjs` and `src/build.mjs`; the letters allowed in the dictionary in `src/build.mjs`; `TEXTS` and the number format in `store/panel.mjs`. Pull requests that make this a setting are welcome.

## Tests

```sh
npm test
```

## License

[MIT](LICENSE). Made by [FeedEdify](https://feededify.com).
