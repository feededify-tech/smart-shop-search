[Українською](README.md) · **English**

# Your buyers type it wrong. Your store finds it anyway.

A smart search for online stores. It understands typos, the wrong keyboard layout and plain words, and it looks at the product photos too. **Free. Your AI agent sets it up for you.**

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
| **Server** | Free | $5 to $15 a month |
| **AI analyses 1,000 products** (once) | Free | Up to $0.10 |
| **AI answers 1,000 search queries** | Free | $0.03 to $0.10 |
| **Who sets it up** | Your AI agent | Your developer |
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

You need an AI agent, such as Claude Code.

**1. Connect FeedEdify to the agent once.** The address of the MCP server is `https://mcp.feededify.com/mcp`. In Claude Code run the command, restart it, type `/mcp`, choose `feededify` and sign in in the browser:

```sh
claude mcp add --transport http --scope user feededify https://mcp.feededify.com/mcp
```

**2. Put in the address of your store, copy the text and send it to the agent.**

```text
Set up the free FeedEdify smart search in my online store.
My store: https://MY-STORE.com

I am not a developer: do everything you can yourself and explain the rest in simple words.

- Work through the FeedEdify MCP server, https://mcp.feededify.com/mcp. If you do not have
  it, connect it or show me how. I sign in in the browser; never ask for my password here.
- Use my FeedEdify project for this store or create one. Find my product feed (Google or
  Meta format) and add it as a catalog. If you cannot find it, tell me where to get it.
  Do not change or delete anything that is already there, and do not buy a plan.
- Start with shop_search_get and do the step it names, one after another, to the end:
  connect the store, add the script line to every page, check it, match the panel to the
  look of my store. If you cannot edit the store, tell me exactly where to paste the line,
  then ask me to open the store once.
- Give me the private link and wait while I try the search on a computer and on a phone.
- Switch it on for buyers only after I say yes.
```

**What is left for you:**

1. Connect FeedEdify to the agent and sign in.
2. Paste one line into your store, if the agent has no access to it.
3. Try the search by a private link and say "yes".

Buyers see nothing new before your "yes". To switch it off, just tell the agent.

## Run it on your own server

This way is for those who have a developer. You need:

- a server with Docker, about 4 GB of memory, and a domain with https;
- an [OpenRouter](https://openrouter.ai) key with money on the account: the AI works through it;
- a product feed in the Google or Meta format.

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
