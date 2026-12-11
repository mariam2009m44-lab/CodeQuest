# Turning the ad slots on

Ads are prepared on the public content pages only. While the switch is off the
site shows no ad, reserves no gap, and makes no request to Google.

## The switch

Everything lives in one file: `js/ads-config.js`.

1. `enabled: false` is the switch. Set it to `true`.
2. `client` is the AdSense publisher ID, `ca-pub-9878389214126283`. It matches
   the line already in `ads.txt` at the site root. Do not change it unless the
   account changes, and change `ads.txt` with it.
3. `units` holds one AdSense ad unit ID per placement. Paste each ID AdSense
   issues, as a string, in the matching entry. A placement whose ID is still
   empty is skipped, so you can fill them one at a time.

```
units: {
  "articles-hub": "",       // articles/index.html
  "article-inline": "",     // each of the eight article pages
  "resources": "",          // resources.html
  "projects-showcase": ""   // projects-showcase.html
}
```

## What the switch controls

- `js/ads.js` reads the config. With `enabled` false it returns before touching
  the page: no markup, no loader, no request.
- With `enabled` true it fills each `.cq-ad-slot[data-cq-ad-slot]` container
  with an AdSense unit and injects `adsbygoogle.js` once. That loader is
  created in `js/ads.js` and nowhere else.
- `css/ads.css` sizes the slot once it is on, so the ad loading does not move
  the page under the reader.

## Where the slots are

Eleven public pages carry exactly one slot each: `articles/index.html`, the
eight pages in `articles/`, `resources.html` and `projects-showcase.html`.
Nothing behind sign-in has a slot: no lesson, quiz, studio, dashboard or
progress page loads `js/ads.js` at all.

The slot markup is a single empty div in each page:

```html
<div class="cq-ad-slot" data-cq-ad-slot="article-inline" aria-hidden="true">…</div>
```

## Before you flip it

- Wait for the AdSense review to pass.
- Update `privacy.html` and `cookies.html`: both currently state that the site
  shows no ads and sets no third-party cookies. That must change in the same
  release, or the site contradicts itself.
- Check the pages at 390px and 1440px with the switch on, in both themes.

## Checking that it is still off

With `enabled: false`, open any public page and watch the network log: there
must be no request to `googlesyndication.com`, `doubleclick.net`,
`googleadservices.com` or `googletagmanager.com`. `tests/browser/ads.test.cjs`
checks this on all eleven pages, along with the page height staying identical
whether the slot markup is present or removed.
