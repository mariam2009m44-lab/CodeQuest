/* CodeQuest ad configuration.
 *
 * The AdSense site code sits in the <head> of the eleven public content pages,
 * so Auto ads can serve there once the account is approved. This file is the
 * switch for the in-page slots only. Read docs/ADS.md before you change it.
 */
window.CODEQUEST_ADS = {
  // THE SWITCH for the in-page slots. false = no slot markup, no extra request.
  // Set it to true only after the ad unit IDs below are filled in.
  enabled: false,

  // AdSense publisher ID. The same value is in ads.txt and in the site code.
  client: "ca-pub-9878389214126283",

  // Ad unit IDs, one per placement. AdSense issues these as numbers; paste each
  // one between the quotes. A placement with an empty id is skipped.
  units: {
    "articles-hub": "",       // articles/index.html
    "article-inline": "",     // each of the eight article pages
    "resources": "",          // resources.html
    "projects-showcase": ""   // projects-showcase.html
  }
};
