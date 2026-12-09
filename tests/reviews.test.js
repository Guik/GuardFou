import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewSiteLinks } from '../src/core/reviews.js';

test('each review site is looked up with the domain', () => {
  const links = Object.fromEntries(reviewSiteLinks('Mirotte.com').map((link) => [link.name, link.url]));
  assert.deepEqual(links, {
    'Signal Arnaques': 'https://www.signal-arnaques.com/?q=mirotte.com',
    Scamdoc: 'https://duckduckgo.com/?q=site%3Ascamdoc.com%20mirotte.com',
    FranceVerif: 'https://franceverif.fr/fr/site/mirotte.com',
    VerifSites: 'https://verifsites.com/?site=mirotte.com',
  });
});

test('no review link for an IP address, a bare host or no domain', () => {
  assert.deepEqual(reviewSiteLinks('192.168.1.10'), []);
  assert.deepEqual(reviewSiteLinks('localhost'), []);
  assert.deepEqual(reviewSiteLinks(null), []);
  assert.deepEqual(reviewSiteLinks('https://evil.com/?x=1'), []);
});
