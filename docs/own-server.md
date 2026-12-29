# Run it on your own server

The code is free, but running it is not. You will need to:

1. rent a server with Docker, about 4 GB of memory, and keep it updated;
2. point a domain at it and set up https;
3. run the two databases: SQLite (settings, tags) and Qdrant (the index). Docker Compose starts them, backups are yours;
4. open an [OpenRouter](https://openrouter.ai) account, add money and create a key for the AI models;
5. have a product feed of the store in the Google / Meta format (XML, CSV or TSV);
6. fit the panel to the store and watch that the service works.

If this is more than you want to do, use the [free way with FeedEdify](../README.en.md).

## Try it on your computer first

You need Node.js 22.18 or newer and Docker.

```sh
npm install
docker run -d --rm -p 127.0.0.1:6333:6333 qdrant/qdrant:v1.21.0
npm run demo
```

The demo opens a small shop on `http://localhost:8090` and prints a link with the smart search in it. Without a key a stand-in answers instead of the models: it shows how everything works, but knows no meaning. Put `OPENROUTER_API_KEY` into `.env` to try the real models on the 12 demo products.


## What it costs

| | About |
|---|---|
| AI for every 1,000 products, once | **up to $0.10** |
| AI for every 1,000 search queries | **$0.03 to $0.10** |
| Server | $5 to $15 a month, depending on the provider |
| Setup and care | your developer's time |

For example, a store with 5,000 products and 30,000 queries a month pays up to $0.50 once and about $1 to $3 a month for AI, plus the server. With FeedEdify all of this is $0.

The AI prices come from our own measurements in December 2026 with the models named in the code. They change with the providers' prices, the size of the photos and the length of the titles; fees for adding money to OpenRouter are not included. The higher price of queries is that of the spare model. The server price is a rough guide.

A product is paid for again only when its title or photo changes. The same query on the same day is answered from memory for free. Limits in the code: 5 USD for the first index of a store and 0.20 USD for each later one (`src/builder.mjs`), and 3,000 paid searches a day per store (`limit`). Set a limit on your OpenRouter key as well.

## Setup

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

**2. Connect the store.** Copy [`examples/store.json`](../examples/store.json) to `stores/my-shop.json` and fill it in.

```sh
docker compose run --rm build node src/cli.mjs connect stores/my-shop.json
```

It prints the line to put into every page of the store. The index is built by itself within a minute or more, depending on the number of products; `list` shows when it is ready, or why it is not. While the store is off, the line changes nothing for buyers.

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

**3. Publish the panel.** Copy [`examples/config.json`](../examples/config.json), set the selectors of the store's search field, its header and, in `openers`, the button or icon that opens the search where the field is hidden (on a phone, in some stores on a computer too), the colours and the categories.

```sh
docker compose run --rm build node src/cli.mjs publish my-shop-0001 stores/my-shop-config.json
```

It prints a link that shows the panel only to you, for 24 hours. Check it on a computer and a phone.

**4. Switch it on**

```sh
docker compose run --rm build node src/cli.mjs live my-shop-0001
```

Other commands: `off`, `link`, `limit`, `report`, `list`, `remove`. Run `src/cli.mjs` without a command to see them all. A change reaches the store within half a minute.

## A model of your own for the queries

`docker compose --profile vectors up -d` also starts a small service that turns queries into vectors on your server (bge-m3, about 600 MB to download, about 2 GB of memory). It answers sooner than OpenRouter, and OpenRouter stays as the spare.

## Copies

Everything that was paid for is in one SQLite file, `/data/search.db` in the volume `data`. The index in Qdrant is built from it again when it is lost.
