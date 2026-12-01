---
inclusion: manual
---

# Submission checklist (load with `#submission`)

Use this before the Dec 1 deploy, on Dec 2 for the write-up, and on Dec 3 before pressing
Submit. Deadline: Dec 4, 2026, 2:00 PM Pacific (4:00 PM Central), no extensions.

## From the Devpost page and the official rules (copied from the PRD)

- [ ] Registered on Devpost for Kiroween 2026
- [ ] Category set to Resurrection, and each bonus prize selected
- [ ] Public GitHub repo holding all source, assets and run instructions
- [ ] Open source license file, showing in the repo's About section
- [ ] /.kiro at the repo root and absent from .gitignore
- [ ] URL to the working app, free to test with no login
- [ ] Text description of features and functionality
- [ ] Demo video under three minutes, public on YouTube, showing the app running
- [ ] No third-party trademarks or copyrighted music in the video
- [ ] Write-up of how Kiro was used
- [ ] Blog post URL and social post URL added to the form
- [ ] Any pre-existing code disclosed
- [ ] Submitted before Dec 4, 2:00 PM Pacific

## Repo checks to run

0. Git and deploy. The local branch is `main`, and `.github/workflows/deploy.yml` deploys on
   every push to `main` (it also accepts `master`). State on Nov 28: `main` is pushed to the
   public repo https://github.com/DJ-Addy/cairn-landscape-studio, Pages is set to deploy from
   GitHub Actions, the `github-pages` environment allows `main`, and the site is live at
   https://dj-addy.github.io/cairn-landscape-studio/. Keep committing with honest dates (no
   backdating); `KIRO_LOG.md` explains the history.
1. `npm ci && npm test && npm run build` pass from a clean clone, and `npm run e2e` passes on a
   machine with Chrome or Edge (163 checks as of Nov 29, covering the atmosphere, objects, terrain shaping and the sample gallery and their verification rounds).
2. The deploy workflow is green and the Pages URL works in a private window, on desktop Chrome
   and on a phone (open a shared link; it must show the scene).
3. The 60-second judge path works on the public URL: open, change preset, change sky, Render,
   Download PNG, Copy link, open the link in a new private window, same scene.
4. Originality: search the shipped interface for the original program's name. It may appear
   only in `README.md` (credits line) and planning docs, never in `src/`, `index.html`,
   `public/` or the built `dist/`. No copied icons, textures, presets, sample scenes or
   screenshots.
5. README: the live demo URL and `docs/screenshot.png` TODOs are replaced; the feature list is
   current (`node scripts/readme-features.mjs` reports no change).
6. `.kiro/specs/*/tasks.md`: tasks are ticked only where the work is confirmed working. On
   Nov 28 every task is ticked except the ones that need the deployed site or a real phone
   (export 6.1 and 6.2, app-shell 7.2); tick those after the deploy-day checks above. Nov 29
   adds two unticked: sample-gallery 6.2 (the Pages site, a second private window and a real
   phone, after the push) and terrain-shaping 11.1 (giving a gallery sample a shape; not done).
7. `KIRO_LOG.md` has an entry for every build day, written from what actually happened.
8. The video says what inspired Cairn without showing the original's interface or logo.
9. The name decision in `product.md` ("Open decision: the name") is made and recorded.
10. `index.html`: replace the commented-out `og:image` block with the absolute URL of a
    1200 x 630 image on the deployed site, or leave it out.
