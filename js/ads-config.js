/* CodeQuest ad configuration.
 *
 * This is the only place ads are switched on. Nothing else in the site reads or
 * sets these values. Read docs/ADS.md before you change anything here.
 */
window.CODEQUEST_ADS = {
  // THE SWITCH. false = the site ships no ad markup and makes no request to
  // Google. Leave it false until AdSense has approved the site, the ad unit IDs
  // below are filled in, and the privacy and cookies pages describe ads.
  enabled: false,

  // AdSense publisher ID. The same value is in ads.txt at the site root.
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
