# Wishspire Hub v0.9.0 — Artwork
Test branch: `artwork-media`. Do not replace main before DM/player tests pass.

## Test
Download the branch ZIP, extract the entire folder, open index.html. It connects to the same Supabase campaign as production. The additive migration `campaign_media.sql` is already applied; do not run it twice. SQL QA in `campaign_media_test.sql` uses rollback-only fixtures.

1. Sign in as DM. Open Archive → Joe (test); add a JPEG/PNG/WebP with a caption. DM-only is checked by default. Open the thumbnail and portrait to check the enlarged image.
2. Sign in as Test Immortal in a different browser; confirm the entry remains visible but the DM-only artwork does not. DM: select Manage, uncheck DM-only, save. Player: Refresh artwork; confirm visibility. Player: upload shared artwork to a party-editable record. Confirm an ordinary player cannot manage artwork visibility.
3. DM: archive the test image, check player refresh hides it; unarchive it and verify the image returns. Archival never deletes image bytes.
4. Attach an image to a Journal note (outside text-editing mode), a floor, and an existing Hall award or record. Confirm an unrevealed floor and its images, private Atlas preparation images, private DM records and unearned awards remain hidden.
5. Verify the current backup workflow succeeds after adding artwork; keep a downloaded, verified archive outside GitHub.
6. Confirm the clock, journal autosave and editing locks work as before.

Images are resized to at most 1600 pixels on the longest edge and stored as compressed raster data (512 KiB maximum per image; 20 MB original file limit; transparency flattened on white). A 128 MiB raw-image budget includes archived media. These rows are included in database exports; a fresh restore test with artwork is still required. Uploads and metadata changes are independently saved; no changes to the parent text revision. Only the DM can change captions, reveal and archive images. Shared media also inherits parent record visibility. Images are never served from public storage URLs. Actual deletion is not exposed through the application.
