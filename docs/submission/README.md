# Submission drafts

Drafts of the Kiroween 2026 texts for Cairn. Nothing here is posted or published.

Kiro wrote the first drafts in session 23 on Dec 1
([transcript](../kiro-sessions/23-submission-drafts.txt)). It was stopped by its monthly usage
limit while trimming the Kiro write-up. Claude Code then fact-checked every draft against the
repo (the code, `KIRO_LOG.md`, `KIRO_TOOLS.md`, the transcripts in `docs/kiro-sessions/`,
`.kiro/` and `git log`) and rewrote the drafts to fix what it found. The main fixes:
- It removed claims that Kiro built the whole project.
- It corrected interface labels in the video script.
- It removed invented events.
- It added the Dec 1 limit.

All drafts use the name "Cairn". If you enter as "Cairn Landscape Studio" (the open decision
in `.kiro/steering/product.md`), update the title lines.

## Files

| File | Where it goes | Still to fill |
| --- | --- | --- |
| `devpost-description.md` | Devpost project story: one section per field, "Built with" in the tags box, "Try it out" in the links | `[VIDEO URL]`; a `[CHECK]` on the "What's next" ideas |
| `kiro-writeup.md` | Devpost field for how Kiro was used | nothing |
| `disclosure.md` | Devpost field for pre-existing code and other tools | nothing |
| `video-script.md` | Record the demo video from it; its end has the YouTube title and description | nothing in the script; its YouTube link fills `[VIDEO URL]` in the Devpost description and social post 2 |
| `blog-post.md` | A public blog post (dev.to, Medium or your own site); then its URL goes in the Devpost form | two `[CHECK]` notes for your own words |
| `social-posts.md` | Two posts (X, and Bluesky or similar); then the post URL goes in the Devpost form | `[VIDEO URL]` in post 2 |

Paste only the text under each heading, not the instruction lines at the top of a file.

## Steps only you can do

From `.kiro/steering/submission.md`. Deadline: Dec 4, 2026, 2:00 PM Pacific (4:00 PM Central).

- [ ] **Devpost registration** for Kiroween 2026, if not done.
- [ ] **Category and bonus prizes.** Set the category to Resurrection. Best Demo is automatic;
      select Bonus Blog and Social Blitz. Best Ghost of Kiroween Past applies only if you
      registered for Kiroween 2025. [CHECK]
- [ ] **Name.** Decide between "Cairn" and "Cairn Landscape Studio" and record the choice in
      `.kiro/steering/product.md` under "Open decision: the name". The repo and live site are
      already public.
- [ ] **Real-phone check.** Open a shared link on a phone: the scene shows, renders and
      downloads (export task 6.2). Open a gallery sample's link too: no gallery, and the
      sample's name as the title (sample-gallery task 6.2). Then tick both tasks and log the
      check with its date in `KIRO_LOG.md`.
- [ ] **Second browser.** Run the judge path once in Firefox, and in Safari or Edge.
- [ ] **Video.** Record from `video-script.md`. Check the cut before uploading:
  - under 3:00;
  - no products on screen other than the browser and Kiro;
  - nothing from the original program;
  - no licensed music.

  Upload it to YouTube as public.
- [ ] **Blog and social.** Fill the `[CHECK]` notes, publish the blog post, make the social
      posts, and add both URLs to the Devpost form.
- [ ] **Final repo checks** after the last commit:
  - `npm ci && npm test && npm run build` from a clean clone;
  - `npm run e2e`;
  - `npm run deployed-check`;
  - `node scripts/readme-features.mjs --check` exits 0;
  - the deploy workflow is green;
  - `npm run build` then `grep -ri bryce src/ index.html public/ dist/` finds nothing.
- [ ] **Kiro log.** Fill in the Dec 2 and Dec 3 entries in `KIRO_LOG.md` from what actually
      happened.
- [ ] **Submit**, aiming for Dec 3.

## Where the inspiration is named

The name of the program that inspired Cairn appears once in `devpost-description.md`
(Inspiration) and once in `blog-post.md` (the opening), as plain credit. It does not appear in
the video script or the social posts.
