# What it can find

[Українською](examples.md)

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

> **Languages.** The search is made for stores in **Ukrainian** with buyers who type in Ukrainian or Russian. This is so for both ways to use it. See [Another language](how-it-works.md#another-language).
