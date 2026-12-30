# Welcome to Ranked {#start "Start"}

Ranked is the team's leaderboard, played as a game. Every player has **LP** (league points), one number that moves the moment your work is scored. Everyone plays by the same rules: any work counts, whoever does it. LP decides your **rank**, from Wood up to Challenger. Every month one **raid boss** stands for the team's goals for that month, and every boss the team beats pays everyone. Ranks, boss drops and weekly wins unlock **gear** for your character and trophies for your home.

This book holds the rules as they are set by default; your admins can change the numbers. It keeps them in one place, so the game itself stays free of explanations. Turn the pages with the arrow buttons or the left and right keys, jump with the bookmarks on the page edge (or the keys 1 to 9), and press Esc to close it.

---

### The game in a minute

1. **Work** earns you LP the moment it is scored: a merged PR, an outreach, a reply, a meeting, a deal or a relevant social post. Every kind of work has a known, fixed LP value.
2. It is a **pure points race** to the top: every piece of work adds straight to your season LP, with no daily cap and no hidden modifiers. Attendance penalties can take LP back. A card shows each change.
3. LP sets your **rank**. Higher ranks unlock gear.
4. Every goal the team beats hurts that month's **raid boss**, pays **+100 LP**, and a fallen boss drops loot.
5. At the end of the season the highest LP wins the **season**. Then LP starts over at 0 for the next race.

> You never claim, size or confirm anything. Scoring runs by itself, all day, and the game only shows you the result. See [What's automatic](#auto).

## How work is scored {#points "Work"}

Everything you ship is scored automatically and adds **LP** directly to your season total (see [Daily LP](#lp)). Every kind of work has a fixed, transparent value.

**There is one normal day, the same for everyone.** Any work counts for anyone: a PR counts the same whoever merges it, and a reply counts the same whoever lands it. Nobody is tied to one kind of work.

![fig:merge](Pull requests) ![fig:envelope](Outreach)

### Impact tiers

Pull requests and social posts are open-ended, so the judge gives each one an impact tier, and the tier sets its points. Outreach does not use tiers: each stage has fixed points (see Outreach below). These are the tiers the judge chooses from, with what each one means:

| Tier | LP | What it means |
| --- | --- | --- |
| None | 0 | No demonstrated impact. |
| Minimal | 2 | A relevant personal social post. |
| Small | 2 | A small shipped change (S). |
| Moderate | 4 | A substantial social post: a launch, a backing or customer announcement, or an evidenced demo. |
| Significant | 4 | A medium shipped change (M): a real feature. |
| Major | 8 | A large shipped change (L): a big piece of work. |

### Pull requests

The app picks up every pull request merged in the company's GitHub organisation as soon as GitHub reports the merge, and sweeps for any it missed every five minutes. A relevance check filters out work that is not for the company, then a judge reads each change and picks its impact. The card keeps a size bucket for now. Line count is not evidence: the judge reads what the change does.

| Size | What it is |
| --- | --- |
| None | Worth nothing: a version bump, a typo |
| S | A small change |
| M | A real feature |
| L | A big piece of work |

- A PR you open is your work, whatever AI tools or agents helped write it.
- Bots (such as dependency updaters) and people who aren't players are skipped.
- Commits straight to a default branch (no PR) are grouped per person, per repo and per day. When the day is over the judge splits them into the features they delivered and sizes each like a PR.
- A PR counts for its game day once the judge rules on it. If that is after the day closed, it counts toward the day then open.

### Outreach

Outreach comes from the email, calendar and LinkedIn messages of whoever does it. Link LinkedIn from your dashboard to have your direct messages count; the dashboard also shows if it needs reconnecting. Email and LinkedIn go through the same stages, points and rules.

Email, LinkedIn messages and outside meetings count when you're dealing with someone outside the company for the company's benefit: winning or doing work, running the company, or building its network.

- **Winning and doing work:** customers and prospects, investors, candidates, and anyone helping us deliver projects, such as contractors, specialist firms and suppliers of data or tools.
- **Running the company:** payroll, benefits, legal, visas, accounting, banking, office services and software. Any dealing with them counts: quotes, questions, support, invoices, refunds, contracts and filings.
- **Building the network:** founders, operators, investors, accelerator staff and other business contacts. Introductions count, whether you make or receive them, and so do sharing another company's raise, swapping advice and arranging to meet.
- **Never counts:** personal life, purely social plans, group events (meetups, dinners, group office hours), mail with no person behind it, and a cold sales pitch you only turn down.
- **Team messages** don't count, whatever address a teammate writes from. Internal meetings follow a separate rule below.
- **Short messages and forwards:** a message with almost no text is judged by who you sent it to. Forwarding an old thread counts only with the person you send it to.

The judge only decides whether a conversation counts and which stage it reached. The points are fixed:

| Stage | Points | What it is |
| --- | --- | --- |
| Outreach | 1 | A conversation you start with someone outside, by email or LinkedIn message, about work that counts |
| Reply | 4 | A real two-way exchange with them, whoever wrote first: booking a call counts, and so does delivery mail with a customer |
| Meeting | 8 | You attended a qualifying outside meeting or an internal meeting other than a daily standup |
| Qualified | 10 | A customer, investor or partner signs an NDA, or a new customer folder appears on Google Drive |
| Deal | 50 | A signed investment, contract, order form or LOI |

When the admins change these points, the change applies to work scored after it; points already earned stay as they are.

**Once per party.** A party is one person's email address or one LinkedIn profile. Outreach and reply each count once per party for each player: a second email or a new thread to the same person adds nothing for you, but three people at one company are three parties. There is no limit per company, suppliers included. Someone's email address and their LinkedIn profile are two parties. Meetings count per meeting, so follow-up meetings with the same person also count.

**Only sent mail.** Only mail that was really sent counts. A draft or a scheduled message scores nothing until it goes out.

**People behind a relay or a shared address.** Someone who writes to you through a message relay, such as a founder community's, is their own person, so each one can score. The same goes for a person behind a shared address such as support@.

**Everyone on a thread.** One thread can credit several people. Your opening message is an outreach with each outside person it is addressed to. When you later write to someone outside who wasn't on the thread yet, that is an outreach with them too. People already on it, even only copied in, are not new, and neither is anyone a teammate already wrote to there. A reply counts with each outside person who writes in the thread and has a real exchange with you: they answer you, or you answer them. Someone who is only copied in and never writes is not a reply, and neither is an automatic answer. Being copied in on a teammate's mail earns you nothing.

**Conversations from before the game.** A conversation that started before the game began reading history still counts from then on: your first message in it since then (a follow-up) is the outreach with everyone it is addressed to, and each person's first answer after it is their reply. Still once per party, and each on its own day.

**Each player's own exchange.** You earn outreach and reply with a party in your own exchange with them, also when a teammate already has. Each is judged on its own, so a "no" for a teammate takes nothing from you, and points never move from one player to another. One exception: a follow-up on a conversation from before the game, with someone a teammate had already written to there, counts only for whoever reached them first.

**Internal meetings.** Hiring, onboarding, working sessions and catch-ups all count. Daily standups earn no meeting points. On Google Meet, you must be on the call at the same time as another person. A notetaker bot doesn't count. Without a Meet link, you and at least one other person must accept the invite. Your colleague doesn't need a Ranked account.

**Joint meetings.** Every teammate who attended gets the full meeting points once. On Google Meet, that means Meet shows you were in the call. For outside meetings without a Meet link, the first teammate counts, and others count if they accepted the invitation. If Meet couldn't see you, for example because you shared a computer, an admin can add you.

**A "no" can change.** If a conversation was turned down and someone writes in it again, it is judged again with the full conversation. A yes is never taken back this way, and an admin's decision stands. Outside meetings and signed documents are judged once.

**Once per counterparty.** A counterparty qualifies once, whether an NDA is signed or a customer folder appears on Google Drive first. Another NDA, notice or folder for the same counterparty adds nothing. A folder counts as qualified, never as a deal. An NDA or contract with a supplier, a contractor or a network contact is neither.

**Once per signed document.** Deals count separately from qualification. Several notices about one signed deal count once, but two separate signed deals with one company count twice.

### Social posts

Personal, original and relevant posts about the company or its field count automatically when there is evidence of publication. **Scoring defaults:** a qualifying post scores **+2** points, and a substantial post (a launch, a backing or customer announcement, or an evidenced demo) **+4**. The WORK page shows the LP each post moved, with its source, link and reason.

- At most **two posts per game day** count.
- Cross-posts of the same content count **once**, not once per platform.
- A thread counts **once**, not once per message.
- Reposts without original substance and unrelated posts do not count.

### Attendance

Attendance is separate from outreach: a standup is not a customer meeting or a task gain. **Attendance defaults:** a **3-minute grace** after the scheduled start, then **-25 LP** for being late or **-50 LP** for being absent. Late and absent are exclusive: **never both** for the same meeting.

- Declining before the meeting's start is exempt.
- Join using your linked company Google account. Anonymous, telephone and unlinked-account joins do not count as attendance. Other participants, including notetakers, do not block the meeting; display names are never used to identify players.
- Unknown attendance evidence stays **pending**, with **no penalty** until it is established. An RSVP change between observations also stays pending when its timing cannot be verified; it is not an exemption and does not remove a finalized penalty.
- Penalties are automatic, flat deductions from your LP. They cannot take LP below zero. The list shows the actual LP lost, which may be less than the nominal penalty near zero.
- There is no manual submission, correction control or shadow mode in the game.

## How LP moves {#lp "Daily LP"}

![fig:clock](Game day: 5 pm to 5 pm)

Ranked is a **pure points race** to the top. Every scored piece of work adds its exact LP straight to your season total — no duels, no hidden ratings, no placement phase, and no daily cap. Attendance penalties come off separately.

### Direct LP

- Every scored piece of work adds straight to your LP (see [Work](#points)). Your tenth task is worth as much as your first, and every player earns the exact same LP for the same work.
- A **game day** runs from 5 pm to 5 pm in the company's time zone, the same for everyone wherever they are. Weekends are game days like any other.

### When LP moves

- **Instant and fixed.** Each time a piece of your work is scored, your LP moves up by that task's exact value, and a card says by how much, like **L PR +8 LP**. Your teammates' work never reduces your LP.
- **Late work counts today.** Work the judge rules on after its day has closed counts toward the day then open, so a closed day never changes.
- **Imported history keeps its day.** Mail, meetings and LinkedIn messages Ranked reads after the fact (when you first connect Google or LinkedIn, or LinkedIn finishes importing your history) count on the day they happened. That is the one way a closed day changes.
- LP never goes below zero.

### New seasons

- **A new season resets everyone's LP to zero** and the race to Challenger starts fresh.
- Won raids add LP on top (see [Raid bosses](#raids)).

Your **match history** (WORK on a player card opens directly to MATCH HISTORY) lists every day: LP from your tasks, attendance penalties, raid wins, the net, and each event with its signed LP. The daily and weekly totals include penalties in the net only once.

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

**Each goal beaten pays +100 LP to every player**, at once, on the day it is spotted. Last month's goals are checked too, so a late tick still counts.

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

A season is one calendar quarter, and each has its own world, art and gear. LP starts at 0 and the race to the top begins fresh each season.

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
- **All day** your LP moves the moment your work is scored. The game day turns over at 5 pm, company time.
- **Every Friday at 5 pm**, company time, the week closes.
- **Late work lands on the day it is scored.** A PR the judge rules on after its day closed counts toward the day then open, so a closed day never changes.

The WORK page on a player card is read only: its four lists are Pull requests, Outreach, Social and Attendance, with sources, evidence links and reasons. The match history shows what was counted and why. You act in the game.
