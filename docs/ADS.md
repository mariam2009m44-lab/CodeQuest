# Ads on CodeQuest

Ads run on the public content pages only. Inside the platform (lessons, exams,
games, studio, dashboard, progress, profile, settings) there is no ad code at
all and no request to Google.

## What is installed now

The AdSense site code sits in the `<head>` of the eleven public content pages:
`articles/index.html`, the eight article pages, `resources.html` and
`projects-showcase.html`. It is the plain AdSense snippet:

```html
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9878389214126283" crossorigin="anonymous"></script>
```

Auto ads is switched on in the AdSense account for the site, so once the site is
approved those eleven pages can carry ads with no further code change. No other
page loads the snippet, so Auto ads cannot appear anywhere else.

`ca-pub-9878389214126283` is the publisher ID. The same value is in `ads.txt` at
the site root. Do not change one without the other.

## The in-page slots (off)

`js/ads-config.js` and `js/ads.js` are a second, optional way to place a fixed
ad unit in the page flow. Each public page reserves one empty slot:

```html
<div class="cq-ad-slot" data-cq-ad-slot="article-inline" aria-hidden="true">…</div>
```

- `enabled: false` is the switch. While it is false, `js/ads.js` returns before
  touching the page: the slot stays empty, hidden and with no height, and no
  extra request is made.
- `units` holds one AdSense ad unit ID per placement. A placement whose ID is
  still empty is skipped.
- With the switch on, `js/ads.js` fills each slot with an `ins.adsbygoogle`
  element and pushes it to the AdSense script the page head already loaded. It
  never loads a second copy of the loader.

## Before you flip the slot switch

- Wait for the AdSense review to pass.
- Fill the unit IDs AdSense issues for each placement.
- Check the pages at 390px and 1440px with the switch on, in both themes.

## Legal pages

`privacy.html` and `cookies.html` describe the AdSense ads, the advertising
cookies Google may set on the public content pages, and the fact that lessons
and account pages carry no ads and no cookies. Any change to where ads run must
change those two pages in the same release.

## Checking it

`tests/browser/ads.test.cjs` checks that the site code is in the eleven public
pages and nowhere else, that the slots stay empty and take no space while the
switch is off, and that a page with the switch on requests the loader exactly
once. `tests/browser/articles.test.cjs` and `tests/browser/legal-pages.test.cjs`
check the same contract from the content and legal side.
