# Judge context

What the AI judges know about your company when they read an event. Set it up in **Admin > Judge context**. Every
source is optional: with all of them off (or failing, or slow), events are judged on their own evidence.

| Source | What the judge gets |
| --- | --- |
| Company brief | The short description (Admin > Company, in every prompt) and an optional longer brief, up to 35% of the budget. |
| Customers and prospects | The entries an event involves (matched by email domain or name), with their relation and notes; the rest of the list by name when there is room. |
| Documents | Text and Markdown files (up to 500,000 characters each), split into passages; the passages that best match the event (BM25 keyword scoring) are included. PDF is not supported yet: paste its text. |
| Web pages | Public pages fetched as text (15 s and 2 MB limits), re-fetched every N hours, and searched like documents. Private, loopback and link-local addresses are refused. |
| MCP servers | Remote servers over Streamable HTTP with a bearer token (stored encrypted). Read-only by policy: the judge calls only the tools you allow, once per event, with a time limit; answers are cached for 10 minutes and clipped to the budget. |

The context for one event is capped at **Most characters of context per event** (default 6,000). It is filled in this
order: brief, customers involved, document and page passages and MCP answers (sharing what is left), other customers.

**What the judge sees** renders the context and the gate and scorer prompts for a sample or pasted event, exactly as
the judges receive them.

MCP arguments are a JSON object per tool. String values can use `{{query}}` (the event's key words), `{{party}}`,
`{{domain}}` (the customer involved), `{{title}}` and `{{kind}}`. With no arguments, the tool's first text parameter
gets `{{query}}`.

## What counts

Judge context says who people are. What counts is in the prompts (**Admin > Prompts**), stated once each:

- **Email, LinkedIn messages and external meetings:** the outreach rule in `relevance-gate`. The judge also files each one under
  a category: customer, investor, partner, hire, supplier (anyone who helps run the company) or network (other business
  contacts). The category is shown in the logs and does not change the points. Signed documents and customer folders are
  never filed as supplier or network.
- **Pull requests and commits:** `relevance-gate-work`. Work a teammate opens is theirs, whatever AI tools helped.

[Internal meetings](connectors/google.md#which-meetings-count) use attendance instead of a judge verdict.
Daily standups never earn meeting points. Internal mail and chat still do not count.

It helps to list suppliers, advisors and teammates' personal addresses in the brief or a document: the judge treats
mail with a teammate as internal whatever address they write from, but it has to be able to tell who they are.

A prompt an admin has edited replaces the default, so an upgrade does not change it. After an upgrade that changes the
rule, compare your version with the new default, or reset it.
