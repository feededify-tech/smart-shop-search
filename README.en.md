[Українською](README.md) · **English**

# Your buyers type it wrong. Your store finds it anyway.

A smart search for online stores. It understands typos, the wrong keyboard layout and plain words, and it looks at the product photos too. **Free. Your AI agent prepares everything, we switch it on.**

![The buyer types, the store shows the right products](docs/images/demo.gif)

<p align="center"><b><a href="#set-it-up-with-one-prompt">Set it up with one prompt ↓</a></b></p>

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

## Set it up with one prompt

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

## Questions

**Is it really free?** Yes. [FeedEdify](https://feededify.com) pays for the server and the AI. The one limit is 10,000 products in all stores of a project together.

**Which stores does it suit?** Stores in Ukrainian, with buyers who type in Ukrainian or Russian. The store needs a product feed, the same file you give to Google or Meta for ads.

**How fresh are the prices?** They are updated once a day, or every hour with a paid FeedEdify plan.

**Is it always right?** No. AI picks the products and sometimes makes a mistake. [How we measured it](docs/examples.en.md)

**Do you keep what buyers type?** No. The words are sent to an AI provider to get the answer and are not stored.

---

### For developers

The code is open under the [MIT license](LICENSE). You can [run it on your own server](docs/own-server.md): then the server and the AI are at your cost. See also [how it works](docs/how-it-works.md).
