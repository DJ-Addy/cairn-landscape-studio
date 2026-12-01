# Submission drafts

Drafts for the Kiroween 2026 Cairn submission. Nothing here is posted or published yet.
All files use the name "Cairn". If you decide to enter as "Cairn Landscape Studio" (see the
open name decision in `.kiro/steering/product.md`), search and replace across all drafts.

---

## Files in this folder

| File | Goes | Placeholders still to fill |
| --- | --- | --- |
| `devpost-description.md` | Devpost project story fields (paste each section into the matching Devpost field; "Built with" goes into the tags box; "Try it out" goes into the links section) | none — the live URL and repo URL are already in |
| `kiro-writeup.md` | Devpost "How Kiro was used" write-up field | none |
| `disclosure.md` | Devpost "Pre-existing code" disclosure field | none |
| `video-script.md` | Record the demo video from this script; upload to YouTube; paste the resulting URL wherever `[VIDEO URL]` appears in `devpost-description.md` and `social-posts.md` | `[VIDEO URL]` (2 places), `[YOUTUBE TITLE]` placeholder in script already has a draft |
| `blog-post.md` | Publish as a blog post (dev.to, Medium, your own site, etc.) then fill the blog URL into the Devpost form | `[BLOG URL]` on the Devpost form; the post itself has no open placeholders |
| `social-posts.md` | Post each message on a social platform (X/Twitter, Mastodon, LinkedIn, etc.) then fill the social URL into the Devpost form | `[VIDEO URL]` in social post 2; social URL for the Devpost form after posting |

---

## Builder-only steps that remain

These come from `.kiro/steering/submission.md`. Tick each one as you go.

- [ ] **Devpost registration.** Register at Kiroween 2026 (deadline Dec 4, 2026, 2:00 PM Pacific).
- [ ] **Category and bonus prizes.** Set the category to Resurrection and select each bonus prize.
- [ ] **Record and upload the video.** Use `video-script.md`. Upload to YouTube (public, under 3:00). Paste the URL wherever `[VIDEO URL]` appears. Add "No third-party trademarks, no copyrighted music."
- [ ] **Fill in the Devpost form.** Paste each section of `devpost-description.md` into the matching field. Add the "Built with" tags. Add the live demo URL and repo URL in the "Try it out" section. Add the blog URL and social post URL.
- [ ] **Name decision.** Record the Cairn / Cairn Landscape Studio choice in `.kiro/steering/product.md` before the repo goes public, and update these drafts if needed. See the open decision entry for context.
- [ ] **Real-phone check.** Open a shared link on a real phone. The phone viewer should orbit, zoom, render and download. (export task 6.2 and sample-gallery task 6.2 in the specs are still open for this.)
- [ ] **Originality check.** Run `grep -r "Bryce" src/ index.html public/ dist/` on the built site and confirm zero matches. The name appears only in `README.md` (credits line) and planning docs.
- [ ] **Blog and social post.** Publish `blog-post.md`, post `social-posts.md`, then add both URLs to the Devpost form.
- [ ] **Submit on Dec 3** (target), no later than Dec 4, 2:00 PM Pacific.

---

## Notes

The video script's shot list says to show the `.kiro/` folder in a file browser and open a
session transcript. Record this segment last, so the other shots are already on disk and can
be shown as context. Keep the total under 3:00 at normal playback speed.

The blog post states near the top that it was written for Kiroween 2026, as required. It
names the inspiration once ("Bryce, the 1990s landscape program") and does not show its
interface.
