# Delivery assets and client budgets

Status: issue #33 PR 2 baseline verified on 2026-12-08; issue #34 profile-boundary delta verified on 2026-12-09. These are delivery guardrails, not a license to remove historical product media merely because it is large.

## Loading rules

- Immediately visible, muted hero video may autoplay. It must use a local poster and contain no unused audio track.
- Authentication video mounts only when its media panel intersects the viewport, so the below-form mobile panel does not download on initial navigation.
- Audio is opt-in. The Split II soundtrack keeps `preload="none"` and cannot call `play()` until the user activates its control.
- Authenticated archive UI must not be requested while the shared Hub bootstrap is signed out, loading, or profile-required.
- Below-the-fold chart code may load when it approaches the viewport. Its non-JavaScript fallback reserves the final layout space.
- A missing media file is a defect, not a fallback. Split One now uses its existing gradients instead of requesting the never-committed `/videos/split-one.mp4`.

## Live media before and after

| Asset | Use | Before | After | Change |
| --- | --- | ---: | ---: | ---: |
| `videos/winter-cup.mp4` | visible Winter Cup archive hero | 47,090,813 B / 4K | 6,814,983 B / 1080p | -85.5% |
| `ecl-earth.mp4` | visible World Cup archive hero | 25,535,827 B | 7,568,559 B | -70.4% |
| `videos/hub-hero-2.mp4` | visible public Hub hero | 3,267,780 B | 2,068,895 B | -36.7% |
| `videos/login-hero.mp4` | visible authentication panel | 1,158,540 B | 990,096 B | -14.5% |
| `split-ii-champ-select.mp3` | user-activated Split II music | 20,101,566 B | unchanged | opt-in, not initial-route media |
| `ecl-logo.png` | repeated site/Hub brand | 984,498 B / 1536x1024 | 21,349 B / 768x512 | -97.8% |

The four active videos are H.264 MP4 with the unused muted audio tracks removed. Their posters total 253,115 bytes. Frame comparisons were visually reviewed at representative timestamps. Active root team logos and Winter Cup transparent logos were resized above their largest rendered requirement and reduced from 15,140,590 to 1,417,038 bytes.

The initial `public/` inventory fell from 243,745,209 to 60,815,540 bytes. The retired 89 MB splash video, its disconnected component, three other code-unreferenced media files, and six unreferenced Winter Cup logo duplicates remain recoverable from Git history. Active World Cup, Winter Cup, Hub, login, Split II audio, kits, test fixtures, and tournament branding remain in the product.

## Next 16 analyzer evidence

Run from a clean dependency install:

```powershell
npx next analyze --output --snapshot delivery
npm run audit:bundle-budgets
```

The analyzer reports compressed client-route reachability, including asynchronous chunks. It therefore verifies the total route cost and module ownership but does not claim that a deferred chunk was transferred initially. Browser evidence below is authoritative for initial navigation.

| Route | Before | After | Delta | Ceiling |
| --- | ---: | ---: | ---: | ---: |
| `/` | 254,645 B | 254,646 B | +1 B | 265 KiB |
| `/hub/dashboard` | 372,785 B | 375,921 B | +3,136 B (+0.8%) | 385 KiB |
| `/hub/me` | 460,052 B | 463,575 B | +3,523 B (+0.8%) | 475 KiB |
| `/hub/players/[slug]` | 460,052 B | 463,575 B | +3,523 B (+0.8%) | 475 KiB |

The small total-reachability increase is the lazy loader and visibility-observer overhead. It is accepted because the large modules moved out of the initial browser request, while the full reachable route remains comfortably inside its ceiling.

On 2026-12-09, a fresh Next 16.5 analyzer run reported materially different absolute route-summary sizes even for the unchanged clean baseline (`424,187 B` for `/`, `555,449 B` for Dashboard, and `633,116 B` for both profile routes). The current absolute budget command therefore fails on the clean baseline and was not used to hide or approve the issue #34 delta. Its ceilings remain unchanged pending a separate analyzer-attribution/rebaseline review. An apples-to-apples analyzer comparison for the profile boundary was `633,116 B` to `636,554 B` (`+3,438 B`, `+0.54%`) because asynchronous refresh chunks remain reachable. Initial browser transfer below is the acceptance evidence for whether those chunks load on navigation.

### Initial browser transfer

Both local production builds used the same machine, Edge channel, 1440x900 viewport, fresh context, signed-out state, and Webpack build. Media bodies were aborted after request observation so they could not skew script bytes.

| Route | Before JS | After JS | Delta | Initial ceiling |
| --- | ---: | ---: | ---: | ---: |
| `/` | 214,572 B | 215,682 B | +1,110 B (+0.5%) | 230 KiB |
| `/login` | 218,498 B | 219,039 B | +541 B (+0.2%) | 235 KiB |
| `/hub/dashboard` | 383,258 B | 249,744 B | -133,514 B (-34.8%) | 270 KiB |
| `/hub/me` | 383,258 B | 249,744 B | -133,514 B (-34.8%) | 270 KiB |

At 320x568 and 390x664, the authentication media panel began at y=714 and did not intersect the viewport. Before this change the login video was still requested; after it, there was no video request. Desktop/visible playback returned HTTP 206, reached `readyState=4`, remained muted and autoplaying, and exposed the expected poster for all four live videos.

Dashboard defers the complete Split II archive until Hub access is authenticated. Profile and public-player routes defer Recharts and the performance radar until it is within 320 px of the viewport. The remaining Profile initial cost is the identity/auth/loading state machine and the main rendered profile surface; the remaining Dashboard initial cost is the shared Hub shell/bootstrap and access gate. Dialog and individual event-tab modules remain inside the authenticated archive chunk because the analyzer attributed only small route-specific pieces to them; creating several more requests did not have evidence of a net browser win. Further component-boundary work belongs to issue #34 and must keep this measured delivery behavior.

### Issue #34 profile refresh boundary

The issue #34 profile slice moved the signed-browser owner refresh implementation into its own module and changed owner, manual, and viewer refresh workflows to dynamic imports. Identity verification, server binding, `openId` validation, snapshot versioning, deduplication, and the authoritative save endpoint are unchanged. The main profile component fell from 2,021 to 1,817 physical lines as a consequence of the boundary, not as its acceptance criterion.

Two clean Node 22 production builds from the same commit base were served locally with Next 16.5/Turbopack. Headless Chromium used a new context for every run and CDP `Network.loadingFinished.encodedDataLength` for script bytes. All three signed-out `/hub/me` runs were identical:

| Route | Before JS | After JS | Delta | Script requests |
| --- | ---: | ---: | ---: | ---: |
| `/hub/me` | 260,839 B | 255,890 B | -4,949 B (-1.9%) | 17 -> 17 |

The before build requested the 14,261-byte chunk containing the signed-browser refresh contract during initial navigation. The after build did not request any chunk containing the owner, manual, or viewer refresh endpoints. Those workflows now load only for a stale owner refresh, an explicit manual refresh, or an enabled viewer-refresh eligibility/action path.

### Issue #34 inhouse read boundaries

The issue #34 inhouse slice aligned the component graph with the #23/#29 DTO split. The recent-five selector remains interactive and imports the pure match report, while the summary archive and standalone detail route now render outside a client boundary. The existing report presentation and DTO values are unchanged; an unreferenced `GoldDiffChart` prototype was removed instead of being preserved as dormant production code.

The same clean Node 22 / Next 16.5 analyzer command was run immediately before and after the extraction:

| Route | Before client reachability | After client reachability | Delta |
| --- | ---: | ---: | ---: |
| `/hub/inhouses` | 494,068 B | 493,540 B | -528 B (-0.1%) |
| `/hub/inhouses/archive` | 494,068 B | 488,347 B | -5,721 B (-1.2%) |
| `/hub/inhouses/[matchId]` | 495,617 B | 488,347 B | -7,270 B (-1.5%) |

The archive and detail routes now have the same client reachability because neither owns route-specific client state. The recent-five route keeps its selector and report code by design; moving that visible interaction behind another request would not be a justified win.

## Enforced asset guardrails

`npm run audit:delivery-assets` fails when:

- all committed public assets exceed 65 MiB;
- Winter Cup, World Cup, Hub, login, opt-in audio, posters, or the repeated ECL logo exceed their reviewed ceilings;
- retired dead assets return;
- poster, audio activation, access-gated archive, profile-chart deferral, or broken Split One request contracts regress.

The analyzer ceilings are checked separately because they require `next analyze` output. CI contract tests exercise both budget evaluators without storing cookies, tokens, route bodies, or provider data.
