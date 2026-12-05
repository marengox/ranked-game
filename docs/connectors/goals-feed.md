# Goals feed

Reads each month's raid goals, and the numbers that measure them, from a system your company already keeps them in (a
dashboard, a planning tool), so they don't have to be typed under **Admin > Seasons & goals**.

## What the feed must answer

Ranked calls `GET <Feed URL>?month=YYYY-MM` with `Authorization: Bearer <Token>`, for this month and last month, about
every minute while the raid pass runs. The answer is JSON:

```json
{
  "goals": [
    { "text": "Sign 3 design partners", "status": "open" },
    { "text": "$50K revenue", "status": "open" },
    { "text": "Publish the changelog", "status": "hit" }
  ],
  "numbers": { "revenue": 41250.5, "deliverables": 7, "hours": null, "cash": 1830000, "net_burn": 62000, "spent": 81000, "compute": 3100 }
}
```

- `goals[].status`: `open`, `hit` or `missed`. A goal marked `hit` in the source is beaten in Ranked.
- `numbers`: any of `revenue`, `deliverables`, `hours`, `cash`, `net_burn`, `spent`, `compute` for that month; leave out
  or `null` what you don't track.
- Up to 50 goals a month; text up to 300 characters.

## How goals are tracked

With the connector on, every raid pass copies this month's and last month's goals in (they replace goals typed by hand).
The judge reads each new goal once and names the number that measures it, with its target and direction (for example
"$50K revenue": `revenue` at least 50000), or none. A goal is beaten when it is marked hit in the source, or when its number
reaches the target ("at most" goals only once the month is over). Every goal beaten pays every player the raid reward,
once; last month's goals are checked too, so a late "hit" still counts.

## Setup

1. Expose the endpoint above in your system, protected by a long random token.
2. In **Admin > Connectors > Goals feed**, enter the Feed URL and the token, press **Test** ("N goals for YYYY-MM;
   numbers: ..."), then turn it on.

If the feed is on a private network next to Ranked (for example `http://dashboard:3000/...` in the same Docker network),
use that address. The token is stored encrypted and is only ever sent to the Feed URL.
