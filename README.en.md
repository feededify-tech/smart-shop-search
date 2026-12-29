[Українською](README.md) · **English**

# Your buyers type it wrong. Your store finds it anyway.

A smart search for online stores. It understands typos, the wrong keyboard layout and plain words, and it looks at the product photos too. **Free. Your AI agent prepares everything, we switch it on.**

![The buyer types, the store shows the right products](docs/images/demo.gif)

<p align="center"><b><a href="#set-it-up-with-one-prompt">Set it up free with one prompt ↓</a></b> &nbsp;·&nbsp; <a href="#run-it-on-your-own-server">Run it on your own server ↓</a></p>

## The same store, the same words

![The query zkbyrf: the usual search found nothing, the smart one found fir trees](docs/images/layout.en.webp)

![“Cookie for a doctor”: the usual search showed random things, the smart one found the medical theme](docs/images/meaning.en.webp)

![“Symbol of the year 2027”: the usual search showed lettering and emblems, the smart one found sheep and goats](docs/images/knowledge.en.webp)

The first four products of real results in a real store, 29 December 2026. [More examples](docs/examples.en.md)

## Try it yourself

The smart search already works in the store **[3dforme.ua](https://3dforme.ua/)**. Open the site, click the search field and type, for example:

- `zkbyrf` ("fir tree" in the wrong keyboard layout)
- `пряник для лікаря` ("cookie for a doctor")
- `топер дешевше 60 грн` ("topper cheaper than 60 UAH")

Or anything in your own words, in Ukrainian or Russian, even with mistakes.

## What your store gets

- **Fewer empty results.** A typo no longer means "nothing found".
- **Products found by their photo**, even when the title says nothing.
- **"Under 60 UAH", "up to 8 cm"** work as plain words.
- **Your design stays.** Results open under your own search field, in your colours.
- **A safety net.** If the smart search fails, your old search comes back by itself.

## What to choose: the FeedEdify server or your own

The search needs a server that answers the buyers. There are two ways, and the search itself is the same in both.

| | FeedEdify server | Your own server |
|---|---|---|
| **Price** | Nothing | A server for $5 to $15 a month, plus the AI |
| **Who sets it up** | Your AI agent and we | Your developer |
| **Who watches it** | We | You |
| **How many products** | Up to 10,000 in a project | As many as your server and budget take |
| **Price updates** | Once a day, every hour with a paid plan | As often as you like, from 5 minutes |
| **Where the data is** | At FeedEdify | With you, but the AI gets the titles, photos and queries through OpenRouter |
| **Changes in the code** | No, only the look of the panel and the words | Any |

**Choose FeedEdify** if you want a search that simply works. For most stores it is the better choice: no server, no developer and no AI bills.

**Choose your own server** if you have more than 10,000 products, the data must stay with you, or you want to change the search itself, and you have a developer to look after it.

You can start with FeedEdify and move to your own server later: the code is open.

## Set it up with one prompt

This is the way with the FeedEdify server.

You need an AI agent, such as Claude Code. Put in the address of your store, copy the text and send it to the agent.

```text
Set up the free FeedEdify smart search in my online store.
My store: https://MY-STORE.com

I am not a developer: do everything you can yourself and explain the rest in simple words.

- Work through the FeedEdify MCP server, https://mcp.feededify.com/mcp. If you do not have
  it, connect it or show me how. I sign in in the browser; never ask for my password here.
- Use my FeedEdify project for this store or create one. Find my product feed (Google or
  Meta format) and add it as a catalog. If you cannot find it, tell me where to get it.
  Do not change or delete anything that is already there, and do not buy a plan.
- When the catalog has loaded, look at my products and my store. Write one phrase about what
  I sell and up to 20 groups of words that my buyers use for the same thing.
- Write an email for me to send to info@feededify.com with the subject "Smart search": the
  address of my store, the names and ids of the project and the catalog, the phrase and the
  words. Show it to me; I will send it myself.
- FeedEdify will answer with one line for my store. Then help me add it to every page, or
  tell me exactly where to paste it.
```

**What is left for you:**

1. Sign in to FeedEdify when the agent asks.
2. Send the email that the agent wrote. We build the search and fit it to the look of your store.
3. Paste the one line from our answer into your store, if the agent has no access to it.
4. Try the search by a private link and say "yes".

Buyers see nothing new before your "yes". To switch it off, just write to us.

## Run it on your own server

This way is for those who have a developer. You need:

- a server with Docker, about 4 GB of memory, and a domain with https;
- an [OpenRouter](https://openrouter.ai) key with money on the account: the AI works through it;
- a product feed in the Google or Meta format.

| What you pay for | About |
|---|---|
| Server | $5 to $15 a month |
| AI for every 1,000 products, once | up to $0.10 |
| AI for every 1,000 queries of buyers | $0.03 to $0.10 |

For example, a store with 5,000 products and 30,000 queries a month pays for the AI up to $0.50 once and about $1 to $3 a month, plus the server. These are our measurements of December 2026; the providers' prices change.

**[Guide for the developer](docs/own-server.md)**: a try on your computer, installation, settings. See also [how it works](docs/how-it-works.md).

## Questions

**Is it really free?** On the FeedEdify server, yes: [FeedEdify](https://feededify.com) pays for the server and the AI. The one limit is 10,000 products in all stores of a project together. On your own server only the code is free.

**Which stores does it suit?** Stores in Ukrainian, with buyers who type in Ukrainian or Russian. The store needs a product feed, the same file you give to Google or Meta for ads.

**How fresh are the prices?** On the FeedEdify server they are updated once a day, or every hour with a paid FeedEdify plan.

**Is it always right?** No. AI picks the products and sometimes makes a mistake. [How we measured it](docs/examples.en.md)

**Do you keep what buyers type?** No. The words are sent to an AI provider to get the answer and are not stored.

## License

[MIT](LICENSE): use the code, change it and sell it for free.
