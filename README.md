# ♾️quest

Tracks WoW Forever characters and compares them on a static site. Every 6 hours a GitHub Action reads each character in `watched.txt` from the official armory, records any change in `site/data/characters.json`, and redeploys the site.

## Setup

In the repo's Settings > Pages, set Source to **GitHub Actions**. No API keys are needed.

## Adding characters

Add a line to `watched.txt`:

```
Person Name, Firstname Lastname
```

The optional third column sets the region (`us`, `eu`, `kr`, `tw`), and the default is `us`.

## Local use

```
npm ci
npx playwright install --with-deps chromium
npm test
npm run collect
npm run preview
```

## Gear progression screenshots

The collector uses Playwright/Chromium to capture each watched character on its first successful run, including characters already tracked before screenshots were added. After that, it captures whenever the current level differs from the last successful screenshot. At level 60 the first successful equipment check saves a new SD/HD baseline. Each subsequent check compares equipped item IDs and permanent enchants by slot with the last successful pair. Swaps, removals and enchant changes trigger a new pair even at the same average item level. Gear history lists the changed slots. Durability, temporary enchants and profession changes are ignored. Changes reversed between six-hour checks cannot be detected.

Images live in `site/screenshots/CHARNAME_REGION/YYYYMMDD_CHARNAME_LEVEL#.png` (UTC date, armory name slug with accents preserved). The region keeps identically named characters separate. A timestamp suffix preserves both images if a character revisits the same level on the same day. The crop includes the character name, portrait and all equipment, ending below the bottom items; site navigation, stats and professions are excluded.

Open **Gear history** beside a character in the comparison table to browse captures by level and date, or open an original image. Captures and their index in `characters.json` are committed and deployed together by the scheduled Action. Failed screenshots appear under **Needs attention**, preserve character data and previous images, and retry at the current level next run. Levels passed between six-hour checks cannot be reconstructed.

## Limits

Blizzard has no documented Forever API, so the collector reads the JSON embedded in the armory page. If Blizzard changes that page, the Action fails and the site lists the affected characters under "Needs attention". Tracked history is kept.

## Quest log

The Quest log tab lists completed quests reported by Blizzard for each watched
character. To enable syncing, create a Battle.net developer client and add
`BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` as GitHub Actions repository
secrets. Run **Collect and deploy** once manually or wait for the next scheduled
run. The site publishes the watched characters' completed quest IDs, names, and
sync timestamps. Credentials and access tokens stay in the collector.

The collector uses Blizzard's Forever character profile namespace and the
completed quests endpoint. Forever support is currently undocumented. If a
sync fails, the tab reports the error and keeps the previous successful list.
Quest lookup by ID also works before a character has synced.

Dialog, objectives and zone information come from TheWoWDB when it has a
matching record. The map marks the general quest zone on the existing world map,
and guide links are available for more detailed directions.

**Do next** lists quests the character can pick up now, at a level that still gives
good experience, busiest zone first. **Quest together** does the same for pairs and
groups: every player named meets the level, class, race, profession and prerequisite
checks. Players must share a region, ruleset and faction.

The Timeline view is a heat chart with a row per character and a column per day, using
the day the collector first saw each quest or level. Select a square, date or name to
list the quests behind it. The filters apply to the chart too. Quests already present at the first sync are
listed as completed before tracking began. Blizzard's completion response has no
turn-in timestamps. It also marks every faction and profession version of some quests
as complete, so the timeline hides versions the character could not have done.

**Completion map** draws a box for every quest a character can finish, grouped by region
and zone: filled when done, outlined when they can pick it up now. Hover over a box for
the quest's details. **Combine everyone** shades each box by how many characters have
done it. Repeatable, holiday and profession quests are left out, as are quests closed off
by a choice or a later step.

Use **Group by** to browse quest records by zone or by linked quest chain.
**Incomplete** compares the selected character's completion history with the
embedded Forever catalog. Suggestions may still require in-game checks, such as
reputation or quests already in a log.

## Where to quest

Zones are ranked by how many quests everyone selected can do now. **Best questing
partners** lists the pairs with the most quests in common. The Mobalytics level guide
is used when a character has no quest sync.

## Prepping for dungeon

On the Dungeons tab, choose a dungeon and who is going. The plan lists the quests to
pick up, grouped into as few zones as possible, then quests that need earlier quests
finished, quests that start inside, and quests nobody can take yet. Ticks are stored
in the browser.

## Worth doing

The Worth doing tab is a hand-picked list of quests whose reward keeps paying off, such as
experience, travel speed or bag space, with each character's progress. Edit the list in
`site/worth-doing.js`.

## Bags

The Bags tab lists every quest known to reward a bag, quiver, ammo pouch or soul bag, with
its slots, pickup and each character's progress. The list is in `site/bags.js`: quests come
from QuestieDB and slots from the Forever client's `ItemSparse` table, with gaps filled from
Wowhead and published guides.

## Quest catalog

The catalog is based on QuestieDB revision
[`5a68449`](https://github.com/Questie/QuestieDB/tree/5a68449a377a079b5266ded5ce8bcc132586de17),
using its Forever records with all of its static corrections applied. See the upstream
[licensing and credits](https://github.com/Questie/QuestieDB/blob/5a68449a377a079b5266ded5ce8bcc132586de17/LICENSE.md).
To regenerate it, run the script from that checkout with Lua 5.1 and gzip.

```sh
cd /path/to/QuestieDB
lua5.1 /path/to/-quest/scripts/build-quest-catalog.lua | gzip -n > /path/to/-quest/site/data/quest-catalog.json.gz
```

The Pages workflow and `npm run preview` unpack the catalog into JSON before serving it. Objectives and zone information load from that file. Full dialog
is supplemented by TheWoWDB where available. Coverage varies by quest and
zone pins mark the general zone.

New gear captures save full armory screenshots in both SD and HD. The Gear history
dialog defaults to SD and offers an SD/HD toggle for paired captures. Existing
images remain in history with their original filenames. The first collection
after this update adds a new pair at each watched character’s current level.
