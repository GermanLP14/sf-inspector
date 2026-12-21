# Store image shotlist

20 promo images for OrgGadget. Same look as the current `store/*.png`: dark gradient background, a headline with one gradient-highlighted phrase, a one-line subhead, and below it a browser window: a Lightning-style page of the demo org "Acme" on the left and OrgGadget in the side panel on the right, the way it is used day to day (not a full-page app). Copy is English and written for Salesforce admins and developers: concrete nouns (triggers, FLS, Tooling API), no fluff.

**Store limits:** the Chrome Web Store shows at most **5 screenshots** (1280×800 or 640×400), plus a small tile (440×280) and a marquee (1400×560). Edge Add-ons allows up to **10**. The **Tier** column says where each one goes:
- **C** = Chrome Web Store (5)
- **E** = Edge Add-ons only (5 more, 10 total)
- **W** = README / landing page / LinkedIn (the other 10)

| # | Tier | Feature | Headline (highlight in *italics*) | Subhead | What to capture |
|---|---|---|---|---|---|
| 1 | C | Hero / metadata explorer | Your whole org, *one search away* | 30+ metadata types and every record. Type a name, an API name or an Id. | Home with the type grid and the search box focused, with results showing |
| 2 | C | Conflict detection | Spot metadata conflicts *before they bite* | Clashing triggers, flow order, retired automations: why it happens and how to fix it. | Conflict drawer on AccountTrigger (current `2-conflict.png`) |
| 3 | C | Built-in IDE | Edit Apex and LWC *without leaving the browser* | Compiles in your org like the Developer Console: errors on the exact line, Validate before you save. | IDE with an Apex class, one underlined error and the problems panel open |
| 4 | C | SOQL console | SOQL with autocomplete *that knows your schema* | REST and Tooling API, results as you type, query history, and exports of up to 100k rows. | Console with the autocomplete popup over a field list, results below |
| 5 | C | Accessed by | Who can access this? *Know in one click.* | Every profile, permission set group and permission set that grants access, with CRUD and active users. | Accessed by drawer on Invoice__c: CRUD chips, tab visibility, "via" lines and the full-access section |
| 6 | E | Record panel | Edit any record *inline, with real errors* | Every field your user can see, grouped and searchable. Validation rule and trigger errors land on the field. | Record panel with one field in edit mode and an error under it |
| 7 | E | Users and Login As | Login As, *without losing your own session* | Search users, see their permissions, and log in as them in a separate incognito session. | Users view with the user drawer open and the Login As / Incognito buttons |
| 8 | E | Schema Builder | Your data model, *as a live canvas* | Objects, lookups and master-details. Find the relationship path between any two objects. | Schema canvas with a highlighted path between two objects |
| 9 | E | Side panel | Keep Salesforce in view. *Work beside it.* | The full explorer in the browser side panel. It follows the org of the tab you're on. | Split screen: Salesforce page on the left, OrgGadget side panel on the right |
| 10 | E | Licenses | Seats, PSLs and packages, *at a glance* | Purchased, used and available licenses, expiring soon, and who holds each one. | Licenses view with KPIs, the "Used up" filter on and a search typed |
| 11 | W | Agentforce | Agentforce, *fully inventoried* | Agents, topics, actions and prompt templates, with checks for actions that point to missing Apex or flows. | Agentforce actions list with one warning badge |
| 12 | W | Excel export | Export to Excel *the way Excel expects it* | Real .xlsx with headers, filters and typed dates. Or CSV, JSON, or copy and paste straight into Sheets. | SOQL results with the export menu open |
| 13 | W | Reports editor | Edit report design *with a live preview* | Groupings, columns, totals, filters and chart. Nothing is saved until you click Save. | Report editor with the chart and the groupings panel |
| 14 | W | Dashboards | Dashboards with *real data*, edited in place | View, filter, refresh and edit Lightning dashboard components. | Dashboard with 4 to 6 widgets |
| 15 | W | Live lists | Lists that *stay in sync* | Re-syncs every minute: new items are highlighted, edits flash and deletions disappear. Your filters stay put. | Metadata list with one row highlighted as new and one flashing |
| 16 | W | Global search | Find any record by *name, email or Id* | SOSL across objects, plus a "contains" search on Subject so new cases show up too. | Data mode with global search results grouped by object |
| 17 | W | Multi-org popup | Every org you're logged in to, *one click apart* | Production, sandbox, scratch and Developer Edition. Expired sessions are filtered out. | Toolbar popup with the current org, 3 other orgs and the favorites |
| 18 | W | Keyboard-first | Built for people who *don't touch the mouse* | Alt+Shift+O, `/`, Alt+Q, Ctrl+Enter, Ctrl+S. Every view is keyboard-navigable. | Collage of key hints over the UI, or the shortcut table styled |
| 19 | W | Security / privacy | Your session. Your permissions. *No servers.* | Talks only to your org. No analytics, no tracking, no remote code. Profile, sharing and FLS enforced on every call. | Diagram: browser → your org, with a crossed-out third-party cloud |
| 20 | W | Custom Metadata | Every `__mdt` record, *in one list* | Custom Metadata Types and all their records, filterable and exportable. | Custom Metadata records list with the type filter open |

**How the images are made (done for the 5 Chrome shots)**
1. `node tools/store/demo/serve.mjs`: serves the app in demo mode, with `chrome` and `fetch` mocked by a fictional org "Acme Corporation" (`tools/store/demo/shim.js`, `data.js`). No real org is touched.
2. `node tools/store/demo/capture.mjs <raw-dir>`: drives headless Edge over the DevTools protocol and saves the raw side-panel captures (440×690, or 600 wide for the IDE; `home-plain` stays full-page for the marquee).
3. `node tools/store/make-store-assets.mjs <raw-dir> <html-dir>`, then `powershell -File tools/store/render-store-assets.ps1 <html-dir> store`: adds headlines, draws the browser with the fake Lightning page (`tools/store/sf-page.mjs`, no Salesforce logos) around the panel capture, and renders 24-bit PNGs.

To add a shot: add its data to `data.js`, a step to `capture.mjs`, and a row to `SHOTS` in `make-store-assets.mjs` (with the background page from `sf-page.mjs`) and `render-store-assets.ps1`.

**Promo tiles**
- Small tile (440×280): the logo + "Your Salesforce org, one click away". Keep the current `promo-small.png`.
- Marquee (1400×560): keep the current `promo-marquee.png`, and change the chips to: Metadata & records · Conflict detection · Accessed by · Apex & LWC IDE · Live SOQL.

**Notes**
- Don't use the Salesforce logo or the word "Salesforce" in large type. Keep the "Not affiliated with Salesforce, Inc." line in the description, not in the images.
- Use only demo data: Acme Corporation and fake users. Never capture a client org (for example the Transbank sandbox).
- Headlines: 6 to 8 words, one highlighted phrase. Subheads: one line, at most about 110 characters.
