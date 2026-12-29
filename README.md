# Smart shop search

A smart search panel for any online store. It is added with one script line, takes over the store's own search field, and finds what the buyer meant, not only what they typed.

## Two ways to use it

The script on your pages needs a server that answers it. You can use ours or run your own.

| | **Hosted by FeedEdify** (recommended) | Your own server |
|---|---|---|
| Price | **Free** | A server every month, plus AI tokens |
| Server, https, databases | Ours | You rent, install, update and back them up |
| AI key | Not needed, we pay for the tokens | Your OpenRouter key and balance |
| Setup | Copy one prompt to your AI agent | [Six steps](#run-it-on-your-own-server) by a developer |
| Failures | We watch the service | You watch it |
| Choose it when | You want the search to work in your store | You need the code or the data on your side |

**For most stores the hosted way is the better one:** the same search, with nothing to rent, install or pay for.

## Free, hosted by FeedEdify

[FeedEdify](https://feededify.com) already runs this search. You pay neither for the server nor for the tokens.

**1. Connect the FeedEdify MCP server to your AI agent.** The address is `https://mcp.feededify.com/mcp`. In Claude Code:

```sh
claude mcp add --transport http feededify https://mcp.feededify.com/mcp
```

In other agents, add the same address as a custom MCP connector. You sign in to FeedEdify in the browser.

**2. Copy this prompt to the agent**, best in the folder with the code of your store, so that it can add the script line itself:

```text
Connect the free FeedEdify smart search to my online store, using the FeedEdify MCP tools.

My store: https://MY-STORE.com
My product feed (Google or Meta format): https://MY-STORE.com/feed.xml

1. Check with whoami that I am signed in. If the tools are missing, tell me how to
   connect https://mcp.feededify.com/mcp.
2. Use projects_list. If there is no project for this store, create one with projects_create.
3. Use catalogs_list. If this feed is not there yet, add it with catalogs_create and wait
   until catalogs_get says it has loaded. Do not change or delete anything that exists.
4. Look at products_list and at my store. Write one phrase about what the store sells, and
   up to 20 groups of words that my buyers use for the same thing. Show them to me, then
   call shop_search_connect.
5. Put the script line it returns into every page of the store, before </body>. If you
   cannot edit the store, tell me exactly where to paste it. When it is published, open
   the store once in a browser, or ask me to, then call shop_search_verify.
6. Look at the store's header, search field, colours and languages, and set the panel with
   shop_search_panel_set so that it looks like a part of the store.
7. Call shop_search_get until the index is ready. Then give me the private link and wait:
   I will try the search on a computer and on a phone. Change the panel if I ask.
8. Only when I say yes, switch it on for buyers with shop_search_switch.

After each step shop_search_get tells you what comes next. Do not buy a plan. Never ask me
for a password in the chat.
```

**3. Try it and say yes.** Buyers see nothing new until you switch the search on, and you can switch it off again at any time by asking the agent.

There is one limit: 10,000 products in all stores of a FeedEdify project together. Without a paid FeedEdify plan, products and prices are refreshed once a day; with a plan, every hour.

## What it can find

These are real answers of the running service, asked on 29 December 2026 in a Ukrainian store of cookie cutters, cake toppers and piping nozzles. The titles there are short, and many say nothing about what is in the photo.

| The buyer types | What is hard about it | What the search shows |
|---|---|---|
| `насадка для троянд` (nozzle for roses) | The products are called only "Насадка 8", "Насадка 10" | Nozzles, picked by what their photos show |
| `топер лелека` (stork topper) | The product's title is just "Топер Топпер" | That one topper, with the stork in the photo |
| `символ 2027 року` (symbol of the year 2027) | One has to know which animal it is | Sheep and goats |
| `пряник для лікаря` (cookie for a doctor) | No title has the word "doctor" | Doctor Aibolit, nurses, a medical set, an ambulance |
| `zkbyrf` | "ялинка" (fir tree) in the wrong keyboard layout | Fir trees |
| `dbhe,rf ялинка` | One word in the wrong layout, one in the right one | Fir tree cutters |
| `рсоянда` | Letters swapped in "троянда" (rose) | Roses |
| `toper z dnem narodzhennya` | Ukrainian in Latin letters | "Happy birthday" toppers |
| `вырубка для пряников лошадь` | A Russian query, Ukrainian products | Horse cutters |
| `форма ялинка до 8 см` (up to 8 cm) | A size limit in plain words | Fir trees of 8 cm and smaller first |
| `топер дешевше 60 грн` (cheaper than 60 UAH) | A price limit in plain words | Only toppers under 60 UAH |
| `топер для футболіста` (topper for a footballer) | The store has none | Nothing under "exact"; footballer cutters as similar |
| `холодильник` (fridge) | The store does not sell it | Nothing, instead of random products |

The service answered these in 0.4 to 0.7 seconds. While the buyer types, products found by words are already on the screen.

**Against an ordinary search.** We took 22 phrases that people type into Google in this niche. The store's own search had a right product among the first eight for 10 of them, an early version of this one for 20. In a later and harder test of 83 queries, about 80 % of the products it should have found were among the exact or similar ones. It does make mistakes: a model picks the products, and its choice can differ from time to time.

**What else it does**

- **Sees the photos.** A model describes each photo once, so a product is found by what is in the picture.
- **Keeps exact and similar apart.** Similar products stand under their own heading.
- **Never leaves a store without search.** When the service fails, is late, or prices were not confirmed for 36 hours, the store's own search comes back by itself.
- **Keeps no queries.** What buyers type is not written to a database or a log. It is sent to the model provider to get an answer.

> **Languages.** The search is made for stores in **Ukrainian** with buyers who type in Ukrainian or Russian. This is so for both ways to use it. See [Another language](#another-language).

## Try the code on your computer

You need Node.js 22.18 or newer and Docker.

```sh
npm install
docker run -d --rm -p 127.0.0.1:6333:6333 qdrant/qdrant:v1.21.0
npm run demo
```

The demo opens a small shop on `http://localhost:8090` and prints a link with the smart search in it. Without a key a stand-in answers instead of the models: it shows how everything works, but knows no meaning. Put `OPENROUTER_API_KEY` into `.env` to try the real models on the 12 demo products.

## Run it on your own server

The code is free, but running it is not. You will need to:

1. rent a server with Docker, about 4 GB of memory, and keep it updated;
2. point a domain at it and set up https;
3. run the two databases: SQLite (settings, tags) and Qdrant (the index). Docker Compose starts them, backups are yours;
4. open an [OpenRouter](https://openrouter.ai) account, add money and create a key for the AI models;
5. have a product feed of the store in the Google / Meta format (XML, CSV or TSV);
6. fit the panel to the store and watch that the service works.

If this is more than you want to do, use the [free hosted way](#free-hosted-by-feededify).

### What it costs

| | About |
|---|---|
| AI for every 1,000 products, once | **up to $0.10** |
| AI for every 1,000 search queries | **$0.03 to $0.10** |
| Server | $5 to $15 a month, depending on the provider |
| Setup and care | your developer's time |

For example, a store with 5,000 products and 30,000 queries a month pays up to $0.50 once and about $1 to $3 a month for AI, plus the server. With FeedEdify all of this is $0.

The AI prices come from our own measurements in December 2026 with the models named in the code. They change with the providers' prices, the size of the photos and the length of the titles; fees for adding money to OpenRouter are not included. The higher price of queries is that of the spare model. The server price is a rough guide.

A product is paid for again only when its title or photo changes. The same query on the same day is answered from memory for free. Limits in the code: 5 USD for the first index of a store and 0.20 USD for each later one (`src/builder.mjs`), and 3,000 paid searches a day per store (`limit`). Set a limit on your OpenRouter key as well.

### Setup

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

[MIT](LICENSE): use it, change it and sell it for free. Made by [FeedEdify](https://feededify.com), which also [hosts it for free](#free-hosted-by-feededify).
