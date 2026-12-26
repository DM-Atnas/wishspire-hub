# Wishspire Hub v0.9.1 — Artwork
Test branch: `artwork-media`. Do not replace main before DM/player tests pass.

## Setup
Download the branch ZIP, extract the entire folder, open index.html. It connects to the same Supabase campaign as production. The additive migrations `campaign_media.sql` and `campaign_media_main.sql` are already applied to Wishspire; do not run them again. On a fresh installation apply them in that order. SQL QA `campaign_media_main_test.sql` uses rollback-only fixtures. Run `node test-media.cjs`, `node test-media-main.cjs`, and `node test-hall-close.cjs` for local mock tests.

## Remaining browser checks
1. As DM, open Archive → Joe (test). Click Set as main picture on an existing shared image. Refresh the page, then upload another picture as Test Immortal. Verify the selected portrait remains; ordinary players lack the main-picture controls.
2. Choose a different main picture, including a DM-only image. Confirm a player sees only eligible shared images and the DM can still see DM-only artwork. Archive a designated image: the fallback is automatic; restoring it does not steal the designation. Use automatic picture to remove the explicit designation.
3. Click landscape and portrait thumbnails; verify the full image is contained within the modal, including on a narrow screen. The viewport-constrained stage preserves aspect ratio.
4. In the Journal, confirm reading/editing/saving still works and Test Immortal can upload artwork to a shared editable entry. Artwork is attached when reading, not while editing text. Verify as DM and confirm text remains unchanged.
5. In the Hall, click Artwork · add or manage on an existing test achievement or record (not the Edit details dialog). Upload an image, set it as main, and confirm that it replaces the icon. Confirm an earned award's shared image is visible to a player and an unearned award is still hidden. Without artwork, the original icon stays.
6. Return to Hub from the Hall with no edits (no warning). Change an unsaved achievement title or artwork setting (warning); cancel leaving and save, then leave without a warning.
7. Save a backup through the existing private backup workflow after adding artwork. Download it, check integrity and run the established isolated restoration test. Never restore into production during a test.

Archive/Atlas upload, privacy, reveal, multiple images and archiving/restoring passed user testing in v0.9.0. Automated database and mock tests passed for v0.9.1. Real browser repro/retest remains necessary.

Images are resized to at most 1600 pixels on the longest edge and stored as compressed raster data (512 KiB maximum per image; 20 MB original file limit; transparency flattened on white). A 128 MiB raw-image budget includes archived media. Rows are designed to be included in database exports; a fresh restore test with artwork is still required. Uploads and metadata changes save independently; no changes to parent text revisions. Only the DM can change captions, reveal, archive or select main images. One main picture per record; players see the newest eligible shared image as fallback if the selection is private or archived. Shared media also inherits parent record visibility. There are no public image URLs or permanent deletion controls.
 
## Source maintenance
`media-gallery.js` and `media-gallery.css` are the canonical gallery files. After editing them, run `python build-media-frames.py` to regenerate the inline copies in Journal and Hall. This is required because the sandboxed pages may be opened from a local file ZIP where relative assets are blocked. Do not add allow-same-origin to the iframe sandbox. The Hub continues to reference the canonical files.
