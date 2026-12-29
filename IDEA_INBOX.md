# DM Idea Inbox — Wishspire 0.9.6

The inbox is DM-only. The tile is on the Hub and no player-facing navigation item was added. Ideas can be filtered by category, status, location or text (including tags and notes). The default view excludes archived ideas. Use Archive/Restore instead of deletion. Each saved change has a previous snapshot; concurrent changes are checked against the original revision. Text is saved explicitly with Save idea; the app warns before leaving unsaved edits. No local browser cache of private idea drafts is used. Gallery uploads are separately saved and always DM-only.

## Capture in a brainstorm chat

When the DM explicitly asks to save an idea (e.g. "Add this to the Wishspire DM Idea Inbox"), use the connected Supabase tool for project gpzwsetzpztsdovpgiud. Confirm the connection/project and schema before writing. Check for duplicates by title/category/location; do not create duplicates or update existing ideas without appropriate direction. Insert with source `chat` and the DM's user_id as created_by; keep undecided details as questions rather than inventing canon. Use the exact current revision when updating existing ideas. Report the saved title and verify the returned row. Never include any ideas in public repo files, auto-promote, delete records, or expose them to players. If the connector is unavailable, provide the same fields in the JSON import format instead.

## Import

Paste a JSON array (or an object with a single `ideas` array) into Import, preview, then confirm the import. A maximum of 50 ideas may be imported per batch. Duplicate names within the same category and location are rejected, including archived ideas.

```json
{"ideas":[{"title":"Example idea","category":"other","status":"concept","location":"","tags":[],"summary":"","details":"","questions":""}]}
```

Categories: npc, team, merchant, inn, point_of_interest, quest, encounter, trap, floor, lore, item, monster, other. Active statuses: concept, development, ready, introduced. Archive and restore use dedicated actions. No production ideas are included in the code or test fixtures.

## Promotion

Create private record makes a separate copy, retaining the original idea; NPC/team copies go to Private DM records, other categories to a DM-only entry in Adventurer records. The latter starts locked and not party editable. Nothing is revealed automatically, and the idea's status is not changed. Artwork stays with the original idea. Changes to the idea do not sync to the copy, and its promotion link prevents duplicate promotions.

## Manual test

1. Extract the test branch ZIP and open index.html using the established local test workflow. Sign in as DM; open DM Idea Inbox (the new tile on the Hub). Create a clearly labeled QA idea, then save.
2. Search for it via tag or location, edit, save and check History. Archive it, choose Archived and restore it. The old status should return.
3. Upload an image to the idea. DM-only checkbox must be fixed; the image must not appear for a player.
4. Preview an import with the example template. Import only if desired. Check duplicate prevention and that a cancelled import adds nothing.
5. Sign into Test Immortal. Confirm no Idea Inbox tile or access through the website. DM-only RLS and promotion already tested as real authenticated player role in Supabase.
6. If you test promotion, use a clearly labeled QA idea and verify the created record is private. Archive any QA ideas afterwards. Do not permanently delete QA data without DM approval.
7. Verify Hub navigation, and that unsaved edits cause a warning before leaving.

`dm_idea_inbox.sql` is already applied. Do not rerun it on production. `dm_idea_inbox_test.sql` executes in a rollback-only transaction. Run all `test-*.cjs` with Node from the repo root. No new local tools are required for manual testing.
