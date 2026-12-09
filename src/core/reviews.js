/**
 * Links to sites where buyers report scams and rate shops, for the domain
 * shown in the popup. Nothing is sent to them: each is only a link, opened
 * when the user clicks it.
 */

// Scamdoc only searches through a form posted with a token; its reports are
// found through a search engine instead.
const REVIEW_SITES = [
  { name: 'Signal Arnaques', url: (domain) => `https://www.signal-arnaques.com/?q=${encodeURIComponent(domain)}` },
  { name: 'Scamdoc', url: (domain) => `https://duckduckgo.com/?q=${encodeURIComponent(`site:scamdoc.com ${domain}`)}` },
  { name: 'FranceVerif', url: (domain) => `https://franceverif.fr/fr/site/${encodeURIComponent(domain)}` },
  { name: 'VerifSites', url: (domain) => `https://verifsites.com/?site=${encodeURIComponent(domain)}` },
];

// A registrable domain ("mirotte.com"), not an IP address or a bare host.
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i;

/**
 * @param {string|null} domain
 * @returns {Array<{ name: string, url: string }>} empty when the domain is
 *   not one these sites can look up
 */
export function reviewSiteLinks(domain) {
  if (!domain || !DOMAIN.test(domain) || /^[\d.]+$/.test(domain)) return [];
  return REVIEW_SITES.map((site) => ({ name: site.name, url: site.url(domain.toLowerCase()) }));
}
