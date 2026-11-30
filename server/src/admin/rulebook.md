<!-- The rule book template: the game's bundled rules.md (game/src/hud/rules/rules.md) with the numbers the admins can change
     replaced by {{placeholders}}. admin/rulebook.js fills them from the active rules. Keep the two in step. -->
# Welcome to {{product}} {#start "Start"}

{{product}} is the team's leaderboard, played as a game. Every player has **LP** (league points), one number that moves the moment your work is scored. Everyone plays by the same rules: any work counts, whoever does it. LP decides your **rank**, from {{firstRank}} up to {{lastRank}}. Every month one **raid boss** stands for the team's goals for that month, and every boss the team beats pays everyone. Ranks, boss drops and weekly wins unlock **gear** for your character and trophies for your home.

This book is written from the rules your admins have set, so every number in it is the one in force. It keeps them in one place, so the game itself stays free of explanations. Turn the pages with the arrow buttons or the left and right keys, jump with the bookmarks on the page edge (or the keys 1 to 9), and press Esc to close it.

---

### The game in a minute

1. **Work** earns you LP at once: a merged PR, a reply, a meeting, a deal or a relevant social post. Attendance penalties can take LP back. A card shows each one.
2. Behind your LP the game keeps a hidden **level**, your long-term pace, like the hidden rating in League. It moves slowly. LP is pulled toward the rank your level deserves, and slips back a little all day.
3. LP sets your **rank**. Higher ranks unlock gear.
4. Every goal the team beats hurts that month's **raid boss**, pays **+{{raid}} LP**, and a fallen boss drops loot.
5. At the end of the season the highest LP wins the **season**. Then LP starts over, but your level stays.

> You never claim, size or confirm anything. Scoring runs by itself, all day, and the game only shows you the result. See [What's automatic](#auto).

## How work is scored {#points "Work"}

Everything you ship is scored, automatically, and turns into LP. You never see a second currency: the game only shows LP and rank. A bigger piece of work is worth more LP than a small one.

**There is one normal day, the same for everyone.** Any work counts for anyone: a PR counts the same whoever merges it, and a reply counts the same whoever lands it. Nobody is tied to one kind of work.

![fig:merge](Pull requests) ![fig:envelope](Outreach)

### Impact tiers

The judge gives every piece of work one impact tier, and the tier sets its points before they turn into LP. These are the tiers it chooses from, with what each one means:

{{tiersTable}}

### Pull requests

Every five minutes the app lists the pull requests merged in the company's GitHub organisation. A relevance check filters out work that is not for the company, then a judge reads each change and picks its impact. The card keeps a size bucket for now. Line count is not evidence: the judge reads what the change does.

| Size | What it is |
| --- | --- |
| None | Worth nothing: a version bump, a typo |
| S | A small change |
| M | A real feature |
| L | A big piece of work |

- Bots and people who aren't players are skipped.
- Commits straight to a default branch (no PR) are grouped per person, per repo and per day. When the day is over the judge splits them into the features they delivered and sizes each like a PR.
- A PR counts for the day it was merged, even if the judge rules on it an hour later.

### Outreach

Outreach comes from the mail and calendar of whoever does it. Outbound outreach and replies count per thread; meetings, qualified leads and deals count once per prospect per stage. It has to be with a customer or prospect, an investor, a partner or a candidate, and about the company's business: vendor billing or support, personal mail, events, automated notifications and introductions you make between two other people do not count. With an investor only an impactful thread counts (a call arranged or followed up, a SAFE, terms or a commitment), not an introduction they never answered. Later stages are worth more.

| Step | What it is |
| --- | --- |
| Outreach | An outbound email thread you start with a customer, prospect, partner or candidate, or one that gets an investor to a call |
| Reply | A real two-way exchange with them, inbound or outbound: booking a call counts, and so does delivery mail with a customer |
| Meeting | A real outside meeting took place |
| Qualified | An NDA is signed |
| Deal | A signed investment, contract, order form or LOI |

Signed-document notices (DocuSign, PandaDoc and the like) and, when the admins connect one, every new folder in the customers folder on Google Drive are found automatically. Each counterparty counts once per stage.

### Social posts

Personal, original and relevant posts about the company or its field count automatically when there is evidence of publication. **Scoring defaults:** a qualifying post scores **+{{social.post}}**, a substantial post **+{{social.launch}}**, and an exceptional substantial post **+{{social.substantial}}** before conversion to LP. The WORK page shows the actual LP, source, link and reason, not this hidden scoring weight.

- At most **{{socialCap}} per game day** count.
- Cross-posts of the same content count **once**, not once per platform.
- A thread counts **once**, not once per message.
- Reposts without original substance and unrelated posts do not count.

### Attendance

Attendance is separate from outreach: a standup is not a customer meeting or a task gain. **Attendance defaults:** a **{{attendance.graceMinutes}}-minute grace** after the scheduled start, then **-{{attendance.late}} LP** for being late or **-{{attendance.absent}} LP** for being absent. Late and absent are exclusive: **never both** for the same meeting.

- Declining before the meeting's start is exempt.
- Join using your linked company Google account. Anonymous, telephone and unlinked-account joins do not count as attendance. Other participants, including notetakers, do not block the meeting; display names are never used to identify players.
- Unknown attendance evidence stays **pending**, with **no penalty** until it is established. An RSVP change between observations also stays pending when its timing cannot be verified; it is not an exemption and does not remove a finalized penalty.
- Penalties are automatic, separate from tasks and slip, and cannot take LP below zero. The list shows the actual LP lost, which may be less than the nominal penalty near zero.
- There is no manual submission, correction control or shadow mode in the game.

## How LP moves {#lp "Daily LP"}

![fig:clock](Game day: {{closeTime}} to {{closeTime}})

Work and attendance move your LP: **tasks add it the moment they are scored**, a hidden **level** says where it should be, the **pull** toward that level changes how much each task pays, and a **slip** takes a little back all day long. Attendance penalties take LP back separately from that slip. Together these reward steady, strong work over a long time, not one big day.

### Tasks add LP at once

- Every PR, reply, meeting, qualified lead, deal or social post that is scored raises your LP straight away, and a card in the game says by how much, like **L PR +6.7 LP**.
- **Tasks earn LP; attendance penalties cost LP.** Penalties are not negative task gains and do not change the slip.
- **More in one day is worth less each.** The first task of a day pays the most and the tenth a good deal less, so piling up volume never runs away with the board.
- A **game day** runs from {{closeTime}} to {{closeTime}} in the company's time zone (the admins set both). A task counts for the day it happened, even if it is scored later.

### Your level

Behind your LP the game keeps a **level**, your long-term pace. It works like the hidden rating (MMR) in League of Legends, and you never see it.

- **It moves slowly.** It is an average of your days that favours recent ones: a good day lifts it a little, and it takes weeks of good work to lift it a lot. Older days still count, a little less with every day that passes.
- **It drops when you are inactive.** Quiet days count as nothing, so a week away, or a long run of days below your own level, pulls it down.
- **It is the same for everyone.** One normal day is the same for every player, whatever work they do.
- **It never resets.** Not at a new season, not ever. You keep your level for as long as you play.

### The pull toward your level

Your level deserves a rank, and your LP is pulled toward it. You do not do anything: it shows in what each task pays.

- **Below the rank your level deserves**, tasks pay more, a lot more the further below you are. A player who has fallen behind their own level catches up fast.
- **Above it**, tasks pay less. Getting ahead of your level is possible, but it gets harder the further you go.
- **Right at it**, tasks pay their plain amount.

### The slip

All day, every day, your LP slips back at a steady pace. The pace follows your level, a little above it, spread evenly over the 24 hours, so there is no moment where a verdict lands. A stronger player slips faster, so staying on top means keeping on working.

- **A day like your level** lands a hair under zero.
- **A stronger day** climbs: the tasks add more than the slip takes.
- **A quiet day costs the full slip**, and the quiet days also pull your level down.
- **Weekends count like any day.** A quiet weekend costs LP.

An example, for someone who sits right at their level, with a normal day worth about 14 LP in tasks and a slip of about 14 LP a day (0.6 LP an hour):

| Your day | LP that day |
| --- | --- |
| A strong day, half as much again as normal | about +4 |
| A normal day | about 0 |
| Half a normal day | about -6 |
| Nothing at all | about -14 |

### Placement and new seasons

- **Placement is for new players.** Your first {{placement}} days ever, counted from your first task, have no slip, so you bank a starting LP while the game learns your level, from how you worked. The game marks you as PLACING until it ends. It happens once, and never again in a later season.
- **A new season resets your LP, not your level.** LP begins every season at 0 and never goes below 0, but your level carries over. A strong player is far below the rank their level deserves, so their tasks pay a lot more and they climb back fast. A player who coasted is not carried by last season's LP.
- Won raids add LP on top (see [Raid bosses](#raids)).

Your **match history** (WORK on a player card opens directly to MATCH HISTORY) lists every day: what its tasks added, attendance penalties separately, what the slip took, the net, and each event with its signed LP. The daily and weekly totals include penalties in the net only once.

## Ranks {#ranks "Ranks"}

{{rankPictures}}

{{rankCount}} ranks, set by your LP. Each one starts at its floor.

- **Promotion is immediate.** Cross a floor and the new rank is yours straight away.
- **Demotion has a buffer.** You only drop a rank once you are more than {{demotionBuffer}} LP below its floor. Until then the game marks you as at risk.
- **{{lastRank}}** is held only by the player in first place.
- Every rank you reach from {{secondRank}} up unlocks its rank item (see [Rewards](#loot)).

---

{{ranksTable}}

## Raid bosses {#raids "Raids"}

![boss:echo](The Echo, December)

Each calendar month brings one themed boss. It stands for the month's **goals**, set by the admins, and fights the whole team at once. There are twelve bosses, three to a season, and each keeps its own look and its own drop.

- **Its HP is what is left of the goals.** Every goal adds its progress to the boss, so a goal at 60% of its target takes 60% of that goal's share of the HP.
- **Goals the numbers can measure** (revenue, deliverables, hours, cash, net burn, money out, compute) are checked every five minutes. Any goal also falls when an admin marks it hit.
- **A "stay under" goal** is only decided once the month is over, and counts as 90% done while the number is within its target. A goal nobody can measure counts as 0 until it is marked hit.
- **No goals set, no fight.** The boss rests.

**Each goal beaten pays +{{raid}} LP to every player**, at once, on the day it is spotted. Last month's goals are checked too, so a late tick still counts.

Beat all of a month's goals and the boss falls: everyone receives its drop. If the month ends first, the boss escapes and you meet the next one.

## Rewards {#loot "Rewards"}

Rewards are fixed items, never random. Nothing is given for just turning up and nothing is taken for losing. You can own each item once, and game rewards never change your LP. Rewards count from the week the game starts; the ranks you had already reached by then are yours too.

### Rank items

Every rank you reach, from {{secondRank}} up to {{lastRank}}, unlocks that rank's item, once. A jump over several ranks grants every skipped one, and a rank reached before the game starts is granted when it starts. They run from ![rarity:uncommon] to ![rarity:legendary].

![item:riveted-vest] ![item:gilded-aegis] ![item:diamond-circlet] ![item:challenger-radiance]

### Weekly set pieces

Whoever closes the week on the most LP wins (a tie shares it): the same LP the standings go by. Your n-th win in a season gives piece n of that season's four-piece set, always ![rarity:rare].

![item:gravelight-hood] ![item:gravelight-coat] ![item:gravelight-breeches] ![item:gravelight-boots]

### Boss drops

The team beats the month's boss and everyone gets its drop, always ![rarity:epic].

![item:lich-phylactery] ![item:gatekeeper-keyblade] ![item:echo-shroud]

### Season legendaries

The highest LP at the season's last close wins it (a tie shares it), always ![rarity:legendary].

![item:soulreaper] ![item:winters-heart] ![item:verdant-wings] ![item:mountain-heart]

Everyone starts in rags: a patched tunic, rope-tied trousers, footwraps, a frayed rope and a walking stick. Rarity is for show for now: ![rarity:common] ![rarity:uncommon] ![rarity:rare] ![rarity:epic] ![rarity:legendary] from plain to prized.

New items carry a NEW badge until you look at them in the wardrobe.

## Seasons {#seasons "Seasons"}

{{seasonIntro}} LP starts at 0 and the climb begins; your level stays, so strong players climb back fast.

| Season | World and raid bosses | Gear |
| --- | --- | --- |
| Oct to Dec | Haunted tower: Lich, Gatekeeper, Echo | Gravelight set, Soulreaper |
| Jan to Mar | Frozen peak: Colossus, Sphinx, Hydra | Rimeguard set, Winter's Heart |
| Apr to Jun | Meadow route: Kraken, Void, Warden | Wildbloom set, Verdant Wings |
| Jul to Sep | Volcanic cavern: Crown, Dragon, Phoenix | Emberforged set, Heart of the Mountain |

---

- **The winner** is whoever has the highest LP at the season's last close. They take the season legendary and a champion trophy for their home.
- The game's colours, light and weather follow the season and the time of day.

![item:soulreaper] ![item:winters-heart] ![item:verdant-wings] ![item:mountain-heart]

## Your character and home {#home "Home"}

![icon:dress](Wardrobe) ![icon:home](Home) ![icon:guestbook](Guestbook)

You play a voxel hero. Your face and hair start as your own identity, and everything else is gear.

### The wardrobe

Choose **Dress up** on your player card. The **Appearance** tab changes your hairstyle and colour, eyes, facial hair, eyewear, skin and extras, and **Save look** keeps it. The **Equipment** tab has a slot each for head, face, torso, belt, legs, feet, both hands, back and aura: hover an item to try it on, click it to wear it. **Collection** shows everything you own. Only you can change your look.

---

### Your home

Every player has a home. Choose **Home** on your card, or **Visit** on someone else's. Anyone can visit; only the owner builds.

- **Walk.** Click the floor to walk there, or use W, A, S, D or the arrow keys.
- **Look.** Drag to look around, use the wheel to zoom, and Q and E to turn the camera.
- **Sit.** Click a chair to sit down. Esc stands you up.
- **Armor stands** show a full outfit. Click one to look at it and drag the figure to turn it. Owners dress their stands.
- **Trophies** for each boss you beat and each season you win appear in your home on their own. Click one for its story.
- **Guestbook.** Visitors sign it from the button at the top right (up to 280 characters, 3 times a day per home), and the lectern holds it in the room.
- **Edit home** (owner only): pick a piece on the left and click to put it down, drag a piece to move it, the arrow keys nudge it a cell, **R** rotates, **Shift** keeps placing, **Esc** puts it back. Undo, redo and save are on the bar.

## What's automatic {#auto "Auto"}

![icon:work](Nothing to claim) ![fig:clock](Every 5 minutes, and daily)

**Scoring is automated from end to end.** Nobody claims a pull request, sizes a piece of work, confirms a ship or excuses a day.

- **Every five minutes** the app collects merged PRs, replies, meetings and signed documents, checks the month's goals for the raid boss, and grants new rewards.
- **The judge** checks relevance and impact before work scores, and rules on signed-document notices.
- **All day** LP moves as work is scored, and slips in the background. The game day turns over at {{closeTime}}, company time.
- **Every {{closeDay}} at {{closeTime}}**, company time, the week closes.
- **Late data lands on the day it happened.** A PR the judge rules on an hour after it merged still counts for the day it merged.

The WORK page on a player card is read only: its four lists are Pull requests, Outreach, Social and Attendance, with sources, evidence links and reasons. The match history shows what was counted and why. You act in the game.
