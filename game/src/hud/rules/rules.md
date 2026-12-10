# Welcome to Ranked {#start "Start"}

Ranked is the team's leaderboard, played as a game. Every player has **LP** (league points), one number that moves the moment your work is scored. Everyone plays by the same rules: any work counts, whoever does it. LP decides your **rank**, from Wood up to Challenger. Every month one **raid boss** stands for the team's goals for that month, and every boss the team beats pays everyone. Ranks, boss drops and weekly wins unlock **gear** for your character and trophies for your home.

This book holds the rules as they are set by default; your admins can change the numbers. It keeps them in one place, so the game itself stays free of explanations. Turn the pages with the arrow buttons or the left and right keys, jump with the bookmarks on the page edge (or the keys 1 to 9), and press Esc to close it.

---

### The game in a minute

1. **Work** earns you points the moment it is scored: a merged PR, a reply, a meeting, a deal or a relevant social post. Every kind of work has a known value.
2. Every **game day** you play a **duel** against each teammate: whoever has more points that day wins it. Win your duels and your LP goes up, lose them and it goes down. Attendance penalties can take LP back. A card shows each change.
3. LP sets your **rank**. Higher ranks unlock gear.
4. Every goal the team beats hurts that month's **raid boss**, pays **+1600 LP**, and a fallen boss drops loot.
5. At the end of the season the highest LP wins the **season**. Then LP starts over at 0, after a fresh placement.

> You never claim, size or confirm anything. Scoring runs by itself, all day, and the game only shows you the result. See [What's automatic](#auto).

## How work is scored {#points "Work"}

Everything you ship is scored automatically and earns **points**. Your points for the day, against the team's, move your LP (see [Daily LP](#lp)). The game itself only shows LP and rank, and this book is where the points live.

**There is one normal day, the same for everyone.** Any work counts for anyone: a PR counts the same whoever merges it, and a reply counts the same whoever lands it. Nobody is tied to one kind of work.

![fig:merge](Pull requests) ![fig:envelope](Outreach)

### Impact tiers

Pull requests and social posts are open-ended, so the judge gives each one an impact tier, and the tier sets its points. Outreach does not use tiers: each stage has fixed points (see Outreach below). These are the tiers the judge chooses from, with what each one means:

| Tier | Points | What it means |
| --- | --- | --- |
| None | 0 | No demonstrated impact. |
| Minimal | 2 | A relevant personal social post. |
| Small | 3 | A small shipped change (S). |
| Moderate | 5 | A substantial social post: a launch, a backing or customer announcement, or an evidenced demo. |
| Significant | 8 | A medium shipped change (M): a real feature. |
| Major | 20 | A large shipped change (L): a big piece of work. |

### Pull requests

The app picks up every pull request merged in the company's GitHub organisation as soon as GitHub reports the merge, and sweeps for any it missed every five minutes. A relevance check filters out work that is not for the company, then a judge reads each change and picks its impact. The card keeps a size bucket for now. Line count is not evidence: the judge reads what the change does.

| Size | What it is |
| --- | --- |
| None | Worth nothing: a version bump, a typo |
| S | A small change |
| M | A real feature |
| L | A big piece of work |

- Bots and people who aren't players are skipped.
- Commits straight to a default branch (no PR) are grouped per person, per repo and per day. When the day is over the judge splits them into the features they delivered and sizes each like a PR.
- A PR counts for its game day once the judge rules on it. If that is after the day closed, it counts toward the day then open.

### Outreach

Outreach comes from the email, calendar and LinkedIn messages of whoever does it. Link LinkedIn from your dashboard to have your direct messages count; the dashboard also shows if it needs reconnecting. Email and LinkedIn go through the same stages, points and rules.

It has to be with a real prospect or customer, an investor, a partner or a candidate, and about the company's business: vendor billing or support, personal mail, events, automated notifications and introductions you make between two other people do not count. With an investor only an impactful conversation counts (a call arranged or followed up, a SAFE, terms or a commitment), not an introduction they never answered.

The judge only decides whether a conversation counts and which stage it reached. The points are fixed:

| Stage | Points | What it is |
| --- | --- | --- |
| Outreach | 1 | A conversation you start with a customer, prospect, partner or candidate, by email or LinkedIn message, or one that gets an investor to a call |
| Reply | 4 | A real two-way exchange with them, inbound or outbound: booking a call counts, and so does delivery mail with a customer |
| Meeting | 12 | A real outside meeting took place |
| Qualified | 25 | An NDA is signed, or a new customer folder appears on Google Drive |
| Deal | 60 | A signed investment, contract, order form or LOI |

When the admins change these points, the change applies to work scored after it; points already earned stay as they are.

**Once per party.** A party is one person's email address or one LinkedIn profile. Outreach, reply and meeting each count once per party: a second email or a new thread to the same person adds nothing, but three people at one company are three parties. Someone's email address and their LinkedIn profile are two parties.

**Conversations from before the game.** A conversation that started before the game began reading history still counts from then on: your first message to that person since then (a follow-up) is their outreach, and their first answer after it is the reply. Still once per party, and each on its own day.

**First to reach it.** Each stage with a party goes to whoever reached it first, by the time of the earliest message, and never moves. Each stage stands alone: if a teammate already earned the outreach with someone, a reply you earn in your own conversation with them still counts for you.

**Once per signed document.** Qualified and deal count once per signed document with a counterparty. Signed-document notices (DocuSign, PandaDoc and the like) are found automatically: several notices about one document count once, and two separate documents with one company count twice. Only a signed document makes a deal. When the admins connect one, every new folder in the customers folder on Google Drive counts as qualified, never as a deal.

### Social posts

Personal, original and relevant posts about the company or its field count automatically when there is evidence of publication. **Scoring defaults:** a qualifying post scores **+2** points, and a substantial post (a launch, a backing or customer announcement, or an evidenced demo) **+5**. The WORK page shows the LP each post moved, with its source, link and reason.

- At most **two posts per game day** count.
- Cross-posts of the same content count **once**, not once per platform.
- A thread counts **once**, not once per message.
- Reposts without original substance and unrelated posts do not count.

### Attendance

Attendance is separate from outreach: a standup is not a customer meeting or a task gain. **Attendance defaults:** a **3-minute grace** after the scheduled start, then **-45 LP** for being late or **-150 LP** for being absent. Late and absent are exclusive: **never both** for the same meeting.

- Declining before the meeting's start is exempt.
- Join using your linked company Google account. Anonymous, telephone and unlinked-account joins do not count as attendance. Other participants, including notetakers, do not block the meeting; display names are never used to identify players.
- Unknown attendance evidence stays **pending**, with **no penalty** until it is established. An RSVP change between observations also stays pending when its timing cannot be verified; it is not an exemption and does not remove a finalized penalty.
- Penalties are automatic, flat and separate from your points: they never change who wins a duel. They cannot take LP below zero. The list shows the actual LP lost, which may be less than the nominal penalty near zero.
- There is no manual submission, correction control or shadow mode in the game.

## How LP moves {#lp "Daily LP"}

![fig:clock](Game day: 5 pm to 5 pm)

Every game day you play a **duel** against each teammate. Your work earns **points**, and whoever has more points that day wins the duel. How much you win or lose by, and against whom, moves your LP. Attendance penalties come off separately.

### Points add up

- Every scored piece of work adds its points to your day (see [Work](#points)). Your tenth task is worth as much as your first, and there is no daily cap.
- A **game day** runs from 5 pm to 5 pm in the company's time zone, the same for everyone wherever they are. Weekends are game days like any other.

### Daily duels

- Every game day you duel **each teammate** playing that day, counting everyone still on zero. More points than them wins the duel, fewer loses it, and the same is a draw worth nothing.
- Your day is the **average of your duels**, so each one counts the same whether the team is small or large. On a quiet day, such as a weekend, most teammates sit on zero, so any work wins duels and resting loses nothing to them.

### Winning by more

A duel won by more points pays more LP, but each extra point is worth a little less than the one before, so one huge day can't swing your LP without limit. **Losses count half**: a duel lost by some points costs half of what winning by as much would pay.

**Who you beat matters.** The game keeps track of how strong each player's recent form is. Beating a stronger teammate pays more, and losing to one costs less. Against a weaker teammate it is the other way round: a win pays less, and a loss costs more.

One duel, by the points it was decided by:

| Decided by | Won against an equal | Lost against an equal | Won against a stronger teammate | Lost against a stronger teammate |
| --- | --- | --- | --- | --- |
| 5 points | +14.4 LP | −7.2 LP | +23.8 LP | −4.4 LP |
| 15 points | +40.2 LP | −20.1 LP | +66.2 LP | −12.2 LP |
| 30 points | +73.0 LP | −36.5 LP | +120.3 LP | −22.1 LP |
| 60 points | +124.8 LP | −62.4 LP | +205.7 LP | −37.8 LP |
| 120 points | +197.8 LP | −98.9 LP | +326.0 LP | −60.0 LP |

### When LP moves

- **Only when you score.** Each time a piece of your work is scored, your LP moves to match your duels at that moment, and a card says by how much, like **L PR +51.8 LP**. Your teammates' work never moves your LP during the day.
- **Teammates' progress.** If teammates scored since your last task, what that did to your duels shows as its own line, **Teammates' progress**, right before your task's line. Your task's own line is only what your work added, so it never shows a loss, and never nothing: when teammates' progress would take you below zero, it comes right after your task's line instead, so the task still shows what it earned.
- **One close line.** At 5 pm one line settles your duels with the day's final points. If teammates caught up after your last task, it takes some back; if they slowed down, it adds.
- **Late work counts today.** Work the judge rules on after its day has closed counts toward the day then open, so a closed day never changes.
- **Imported history keeps its day.** Mail, meetings and LinkedIn messages Ranked reads after the fact (when you first connect Google or LinkedIn, or LinkedIn finishes importing your history) count on the day they happened. That is the one way a closed day changes.
- LP never goes below zero.

### PTO

- Mark a day as **PTO** on your dashboard, today or any day after. On a PTO day you have no duels: your LP does not move, and your teammates do not duel you that day.
- When the admins turn it on, an out-of-office event in your company calendar marks the days it covers as PTO for you.

### Placement and new seasons

- **Every season starts with placement.** Its first 14 days are played as normal, losses included, but who you beat does not matter yet: every duel is worth the same against anyone, so everyone starts on equal terms. The game marks you as PLACING until it ends.
- **New players get their own placement:** their first 14 days, counted from their first scored work.
- **A new season resets your LP to zero**, but the game remembers everyone's recent form, so after placement beating a strong player still pays more.
- When these rules arrived mid-season, everyone kept their LP and a placement began for everyone.
- Won raids add LP on top (see [Raid bosses](#raids)).

Your **match history** (WORK on a player card opens directly to MATCH HISTORY) lists every day: LP from your tasks (what each task added to your duels), the close line, attendance penalties, raid wins, the net, and each event with its signed LP, teammates' progress lines included. The daily and weekly totals include penalties in the net only once.

## Ranks {#ranks "Ranks"}

![rank:wood](-) ![rank:iron](-) ![rank:bronze](-) ![rank:silver](-) ![rank:gold](-) ![rank:platinum](-) ![rank:diamond](-) ![rank:challenger](-)

Eight ranks, set by your LP. Each one starts at its floor.

- **Promotion is immediate.** Cross a floor and the new rank is yours straight away.
- **Demotion has a buffer.** You only drop a rank once you are more than 75 LP below its floor. Until then the game marks you as at risk.
- **Challenger** is held only by the player in first place.
- Every rank you reach from Iron up unlocks its rank item (see [Rewards](#loot)).

---

| Rank | From LP |
| --- | --- |
| ![rank:wood] Wood | 0 |
| ![rank:iron] Iron | 400 |
| ![rank:bronze] Bronze | 800 |
| ![rank:silver] Silver | 1200 |
| ![rank:gold] Gold | 1600 |
| ![rank:platinum] Platinum | 2000 |
| ![rank:diamond] Diamond | 2400 |
| ![rank:challenger] Challenger | 2800, and first place |

## Raid bosses {#raids "Raids"}

![boss:echo](The Echo, December)

Each calendar month brings one themed boss. It stands for the month's **goals**, set by the admins, and fights the whole team at once. There are twelve bosses, three to a season, and each keeps its own look and its own drop.

- **Its HP is what is left of the goals.** Every goal adds its progress to the boss, so a goal at 60% of its target takes 60% of that goal's share of the HP.
- **Goals the numbers can measure** (revenue, deliverables, hours, cash, net burn, money out, compute) are checked every five minutes. Any goal also falls when an admin marks it hit.
- **A "stay under" goal** is only decided once the month is over, and counts as 90% done while the number is within its target. A goal nobody can measure counts as 0 until it is marked hit.
- **No goals set, no fight.** The boss rests.

**Each goal beaten pays +1600 LP to every player**, at once, on the day it is spotted. Last month's goals are checked too, so a late tick still counts.

Beat all of a month's goals and the boss falls: everyone receives its drop. If the month ends first, the boss escapes and you meet the next one.

## Rewards {#loot "Rewards"}

Rewards are fixed items, never random. Nothing is given for just turning up and nothing is taken for losing. You can own each item once, and game rewards never change your LP. Rewards count from the week the game starts; the ranks you had already reached by then are yours too.

### Rank items

Every rank you reach, from Iron up to Challenger, unlocks that rank's item, once. A jump over several ranks grants every skipped one, and a rank reached before the game starts is granted when it starts. They run from ![rarity:uncommon] to ![rarity:legendary].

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

A season is one calendar quarter, and each has its own world, art and gear. LP starts at 0 with a fresh placement and the climb begins; your recent form carries over, so strong players climb back fast.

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

![icon:work](Nothing to claim) ![fig:clock](As it happens, and daily)

**Scoring is automated from end to end.** Nobody claims a pull request, sizes a piece of work or confirms a ship.

- **As it happens** the app hears about merged PRs, email and LinkedIn messages, meetings and signed documents from GitHub, Google and LinkedIn (when your admins have turned those notifications on) and scores them straight away, usually within a minute. New rewards are granted the moment LP moves.
- **Every five minutes** a full sweep collects anything a notification missed and checks the month's goals for the raid boss.
- **The judge** checks relevance before work scores and sizes PRs and social posts. For outreach it only decides whether it counts and which stage it reached, and rules on signed-document notices.
- **All day** your LP moves as your work is scored, and once more at the close line. The game day turns over at 5 pm, company time.
- **Every Friday at 5 pm**, company time, the week closes.
- **Late work lands on the day it is scored.** A PR the judge rules on after its day closed counts toward the day then open, so a closed day never changes.

The WORK page on a player card is read only: its four lists are Pull requests, Outreach, Social and Attendance, with sources, evidence links and reasons. The match history shows what was counted and why. You act in the game.
