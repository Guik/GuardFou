import './helpers/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectTechnologies,
  detectSocialLinks,
  findLegalLinks,
  pageLooksLikeOwnLegalDocument,
  extractPhysicalAddress,
  guessLanguage,
  analyzeLegalText,
  summarizeSeoMeta,
  stripHtmlToText,
  extractContactLinks,
  checkMandatoryLegalMentions,
} from '../src/core/identity.js';

test('detectTechnologies finds WooCommerce/WordPress markers', () => {
  const html = '<link rel="stylesheet" href="/wp-content/themes/foo/style.css">';
  assert.deepEqual(detectTechnologies(html, null), ['WordPress / WooCommerce']);
});

test('detectTechnologies includes the generator meta tag verbatim', () => {
  assert.deepEqual(detectTechnologies('<html></html>', 'WordPress 6.4'), ['WordPress 6.4']);
});

test('detectTechnologies recognises site builders and frameworks', () => {
  const cases = {
    Lovable: 'https://cdn.gpteng.co/gptengineer.js',
    Framer: 'https://framerusercontent.com/sites/abc/script_main.mjs',
    Webflow: 'https://cdn.prod.website-files.com/123/css/site.webflow.css',
    'Hostinger Website Builder': 'https://assets.zyrosite.com/app.js',
    'GoDaddy Website Builder': 'https://img1.wsimg.com/blobby/go/app.js',
    Jimdo: 'https://assets.jimstatic.com/web.css',
    Duda: 'https://irp.cdn-website.com/abc/files/style.css',
    'Square Online / Weebly': 'https://cdn2.editmysite.com/js/site.js',
    Odoo: '/web/assets/1/abc/web.assets_frontend.min.js',
    'Next.js': 'https://example.fr/_next/static/chunks/main-abc.js',
    Nuxt: 'https://example.fr/_nuxt/entry.abc.js',
    Vite: 'https://example.fr/assets/index-BxK3_a9Z.js',
  };
  for (const [name, hint] of Object.entries(cases)) {
    assert.deepEqual(detectTechnologies(hint, null), [name], name);
  }
});

test('detectTechnologies ignores look-alike paths', () => {
  assert.deepEqual(detectTechnologies('https://example.fr/assets/index.js https://example.fr/next/static/app.js', null), []);
});

test('detectTechnologies returns an empty array when nothing matches', () => {
  assert.deepEqual(detectTechnologies('<html><body>hello</body></html>', null), []);
});

test('detectSocialLinks finds known platforms and dedupes by platform', () => {
  const hrefs = [
    'https://www.facebook.com/chausson',
    'https://instagram.com/chausson',
    'https://www.facebook.com/chausson/about', // duplicate platform, should be ignored
    'https://example.com/not-social',
  ];
  const result = detectSocialLinks(hrefs);
  assert.equal(result.length, 2);
  assert.ok(result.some((r) => r.platform === 'Facebook' && r.url === hrefs[0]));
  assert.ok(result.some((r) => r.platform === 'Instagram'));
});

test('detectSocialLinks does not mistake netflix.com for x.com', () => {
  assert.deepEqual(detectSocialLinks(['https://www.netflix.com/browse']), []);
});

test('detectSocialLinks skips non-absolute hrefs instead of guessing', () => {
  assert.deepEqual(detectSocialLinks(['#', '/relative/path', 'javascript:void(0)']), []);
});

// a.href (the DOM property collect.js actually uses) is always an absolute
// URL, so these fixtures use absolute URLs too rather than bare paths.
test('findLegalLinks filters by link text', () => {
  const links = [
    { text: 'Mentions légales', href: 'https://example.fr/mentions-legales' },
    { text: 'Accueil', href: 'https://example.fr/' },
    { text: 'CGV', href: 'https://example.fr/cgv' },
    { text: 'Politique de confidentialité', href: 'https://example.fr/politique-de-confidentialite' },
  ];
  const result = findLegalLinks(links, 'example.fr');
  assert.equal(result.length, 3);
  assert.ok(result.some((l) => l.href.endsWith('/mentions-legales')));
  assert.ok(result.some((l) => l.href.endsWith('/cgv')));
  assert.ok(result.some((l) => l.href.endsWith('/politique-de-confidentialite')));
});

test('findLegalLinks prioritizes "mentions légales" over a privacy policy when both exist', () => {
  const links = [
    // Privacy policy appears first in the DOM, as is common in footers.
    { text: 'Politique de confidentialité', href: 'https://example.fr/politique-de-confidentialite' },
    { text: 'Mentions légales', href: 'https://example.fr/mentions-legales' },
    { text: 'CGV', href: 'https://example.fr/cgv' },
  ];
  const result = findLegalLinks(links, 'example.fr');
  assert.ok(result[0].href.endsWith('/mentions-legales'));
});

test('findLegalLinks falls back to CGV/CGU, then privacy policy, when no mentions légales link exists', () => {
  const withCgv = findLegalLinks(
    [
      { text: 'Politique de confidentialité', href: 'https://example.fr/privacy' },
      { text: 'CGV', href: 'https://example.fr/cgv' },
    ],
    'example.fr',
  );
  assert.ok(withCgv[0].href.endsWith('/cgv'));

  const privacyOnly = findLegalLinks([{ text: 'Politique de confidentialité', href: 'https://example.fr/privacy' }], 'example.fr');
  assert.ok(privacyOnly[0].href.endsWith('/privacy'));
});

test('a shop’s terms of service count as a legal page, before its privacy policy', () => {
  const links = [
    { text: 'Politique de confidentialité', href: 'https://shop.com/policies/privacy-policy' },
    { text: "Conditions d'utilisation", href: 'https://shop.com/policies/terms-of-service' },
  ];
  assert.ok(findLegalLinks(links, 'shop.com')[0].href.endsWith('/terms-of-service'));
  assert.equal(findLegalLinks([{ text: 'Terms of Service', href: 'https://shop.com/tos' }], 'shop.com').length, 1);
  assert.equal(pageLooksLikeOwnLegalDocument(null, 'https://shop.com/policies/terms-of-service'), true);
  assert.equal(pageLooksLikeOwnLegalDocument(null, 'https://shop.com/pages/conditions-d-utilisation'), true);
});

// Real bug: adepem.com links to iubenda.com for its privacy policy (common
// pattern — many sites outsource privacy-policy hosting to a third-party
// generator, often via a cookie-consent banner). That page is a generic
// templated notice hosted by Iubenda, not adepem.com, and structurally
// cannot contain adepem's own SIRET/dénomination/hébergeur — checking it
// for mandatory mentions isn't weaker evidence, it's the wrong document.
test('findLegalLinks excludes a legal-looking link that points to a different domain entirely', () => {
  const links = [
    { text: 'Politique de confidentialité', href: 'https://www.iubenda.com/privacy-policy/95071294' },
  ];
  assert.deepEqual(findLegalLinks(links, 'adepem.com'), []);
});

test('findLegalLinks still accepts a same-domain link served from a subdomain', () => {
  const links = [{ text: 'Mentions légales', href: 'https://legal.example.fr/mentions-legales' }];
  const result = findLegalLinks(links, 'example.fr');
  assert.equal(result.length, 1);
});

test('findLegalLinks skips a link with an unparsable href rather than guessing', () => {
  assert.deepEqual(findLegalLinks([{ text: 'Mentions légales', href: 'not a url' }], 'example.fr'), []);
});

// Real case: adepem.com's own CGV page doesn't link to itself in its nav
// (common — many sites don't hyperlink the "you are here" item), so once
// the Iubenda third-party link is correctly excluded, nothing was left to
// check at all.
test('pageLooksLikeOwnLegalDocument recognises the real adepem.com CGV URL by its path', () => {
  assert.equal(pageLooksLikeOwnLegalDocument(null, 'https://www.adepem.com/conditions-generales-vente'), true);
});

test('pageLooksLikeOwnLegalDocument recognises a legal-sounding title', () => {
  assert.equal(pageLooksLikeOwnLegalDocument('Mentions légales - Ma Boutique', 'https://example.fr/infos'), true);
});

test('pageLooksLikeOwnLegalDocument returns false for an ordinary page', () => {
  assert.equal(pageLooksLikeOwnLegalDocument('Accueil - Ma Boutique', 'https://example.fr/'), false);
});

test('pageLooksLikeOwnLegalDocument handles an unparsable URL gracefully', () => {
  assert.equal(pageLooksLikeOwnLegalDocument('Accueil', 'not a url'), false);
});

test('extractPhysicalAddress finds a plausible French address', () => {
  const text = 'Notre siège : 12 rue des Lilas, 75001 Paris. Contactez-nous.';
  const address = extractPhysicalAddress(text);
  assert.ok(address);
  assert.ok(address.includes('75001'));
});

test('extractPhysicalAddress returns null with no address-like text', () => {
  assert.equal(extractPhysicalAddress('Bienvenue sur notre site, aucune adresse ici.'), null);
});

test('guessLanguage recognises French and English text', () => {
  const fr = 'Les présentes mentions légales sont applicables à tous les utilisateurs du site pour toute commande effectuée avec nous.';
  const en = 'These terms and conditions apply to all users of the website for any order placed with us and our team.';
  assert.equal(guessLanguage(fr), 'fr');
  assert.equal(guessLanguage(en), 'en');
});

test('guessLanguage returns unknown for too-short text', () => {
  assert.equal(guessLanguage('Hello world'), 'unknown');
});

test('analyzeLegalText flags a language mismatch', () => {
  const en = 'These terms and conditions apply to all users of the website for any order placed with us and our team right now.';
  const result = analyzeLegalText(en, 'fr');
  assert.equal(result.present, true);
  assert.equal(result.detectedLang, 'en');
  assert.equal(result.languageMismatch, true);
});

test('analyzeLegalText flags missing legal text', () => {
  const result = analyzeLegalText(null, 'fr');
  assert.equal(result.present, false);
});

test('analyzeLegalText flags a suspiciously short legal page', () => {
  const result = analyzeLegalText('Mentions légales.', 'fr');
  assert.equal(result.tooShort, true);
});

test('stripHtmlToText removes scripts, styles, tags and decodes entities', () => {
  const html = `
    <html><head><style>.a{color:red}</style><script>var x = 1 < 2;</script></head>
    <body><p>Mentions l&eacute;gales &amp; CGV</p><p>Soci&eacute;t&eacute; &quot;Chausson&quot; &nbsp; 12 rue des Lilas</p></body></html>
  `;
  const text = stripHtmlToText(html);
  assert.ok(!text.includes('color:red'));
  assert.ok(!text.includes('var x'));
  assert.ok(text.includes('Mentions légales')); // &eacute; actually decoded to "é", not left as "&eacute;"
  assert.ok(text.includes('& CGV')); // &amp; decoded
  assert.ok(text.includes('"Chausson"')); // &quot; decoded
  assert.ok(text.includes('12 rue des Lilas')); // &nbsp; turned into a space, not glued
});

// Real bug: www.adepem.com's legal page HTML-encodes accented letters and
// the euro sign as named entities ("D&eacute;nomination", "&euro;") rather
// than embedding the literal characters, which silently broke the
// mandatory-mentions regexes until stripHtmlToText decoded more than the
// basic five entities.
test('stripHtmlToText decodes accented-letter and currency entities, not just the basic five', () => {
  assert.equal(stripHtmlToText('D&eacute;nomination'), 'Dénomination');
  assert.equal(stripHtmlToText('15,90&nbsp;&euro;'), '15,90 €');
  assert.equal(stripHtmlToText('Soci&eacute;t&eacute; Fran&ccedil;aise'), 'Société Française');
});

test('stripHtmlToText decodes numeric entities (decimal and hex)', () => {
  assert.equal(stripHtmlToText('D&#233;nomination'), 'Dénomination');
  assert.equal(stripHtmlToText('D&#xe9;nomination'), 'Dénomination');
});

test('stripHtmlToText leaves an unrecognized named entity as-is rather than guessing', () => {
  assert.equal(stripHtmlToText('&notarealentity;'), '&notarealentity;');
});

test('extractContactLinks pulls email and phone out of mailto:/tel: hrefs', () => {
  const html = '<a href="mailto:contact@adepem.com">Nous contacter</a> <a href="tel:+33477123456">Appelez-nous</a>';
  const links = extractContactLinks(html);
  assert.ok(links.includes('contact@adepem.com'));
  assert.ok(links.includes('+33477123456'));
});

test('extractContactLinks finds nothing when there are no mailto:/tel: links', () => {
  assert.equal(extractContactLinks('<a href="/contact">Nous contacter</a>'), '');
});

test('a mailto: link whose visible text has no email is still detected as contact info once appended', () => {
  const html = '<a href="mailto:contact@adepem.com">Nous contacter</a>';
  const visibleText = stripHtmlToText(html);
  assert.ok(!visibleText.includes('@')); // the visible text alone has no email
  const combined = `${visibleText} ${extractContactLinks(html)}`;
  const result = checkMandatoryLegalMentions(`${combined} Dénomination sociale: Test. SIRET: 123 456 789 00012. 1 rue de Paris 75001 Paris.`);
  assert.equal(result.universal.find((m) => m.key === 'contact').present, true);
});

test('checkMandatoryLegalMentions returns null with no text', () => {
  assert.equal(checkMandatoryLegalMentions(null), null);
  assert.equal(checkMandatoryLegalMentions(''), null);
});

test('checkMandatoryLegalMentions finds a complete SARL legal notice', () => {
  const text = `
    Chausson Matériaux, SARL au capital social de 50 000 euros.
    Siège social : 12 rue des Lilas, 75001 Paris.
    SIRET : 123 456 789 00012 — RCS Paris B 123 456 789.
    N° TVA intracommunautaire : FR12 345678901.
    Contact : contact@chausson.fr — 01 23 45 67 89.
    Directeur de la publication : Jean Dupont.
    Hébergeur : OVH SAS, 2 rue Kellermann, 59100 Roubaix.
    Médiateur de la consommation : CM2C, en cas de litige non résolu.
  `;
  const result = checkMandatoryLegalMentions(text);
  assert.equal(result.missingUniversalCount, 0);
  assert.equal(result.missingConditionalCount, 0);
  assert.ok(result.universal.every((m) => m.present));
  assert.ok(result.conditional.every((m) => m.present));
});

test('checkMandatoryLegalMentions flags a near-empty templated notice', () => {
  const text = 'Mentions légales. Tous droits réservés.';
  const result = checkMandatoryLegalMentions(text);
  assert.equal(result.missingUniversalCount, 6);
  assert.equal(result.missingConditionalCount, 4);
});

test('checkMandatoryLegalMentions does not require RCS/capital for a sole trader', () => {
  const text = `
    Jean Martin, auto-entrepreneur.
    Adresse : 5 avenue Victor Hugo, 69002 Lyon.
    SIRET : 987 654 321 00019.
    Contact : jean.martin@example.fr.
    Hébergeur : OVH SAS, Roubaix.
    Directeur de la publication : Jean Martin.
  `;
  const result = checkMandatoryLegalMentions(text);
  assert.equal(result.missingUniversalCount, 0);
  // RCS/capital social correctly don't apply to a sole trader, so they're
  // absent here — the caller weights this tier lower for exactly that reason.
  assert.ok(result.missingConditionalCount > 0);
});

// Real text from www.adepem.com/conditions-generales-vente. Caught three
// false negatives on this real page: no legal-form keyword (just
// "Dénomination sociale:" with no SARL/SAS/etc after it), the SIREN given
// only via "RCS Paris B ..." with no "SIREN" label, and "Capital:" without
// the word "social".
test('checkMandatoryLegalMentions reads the real adepem.com CGV page correctly', () => {
  const text = `Dénomination sociale: ADEPEM
Capital: 15.244,90 Euros
Siège social: 104 rue de Maubeuge 75010 PARIS
Immatriculation: RCS Paris B 321045395
Code APE: 514F
N° TVA intracommunautaire: FR-321 045 395 00019
Site web: https://www.adepem.com`;
  const result = checkMandatoryLegalMentions(text);
  const present = (key) => [...result.universal, ...result.conditional].find((m) => m.key === key).present;
  assert.equal(present('legalForm'), true);
  assert.equal(present('siren'), true);
  assert.equal(present('address'), true);
  assert.equal(present('rcs'), true);
  assert.equal(present('capital'), true);
  assert.equal(present('vat'), true);
  // Genuinely absent from this excerpt, not detection bugs:
  assert.equal(present('contact'), false);
  assert.equal(present('host'), false);
  assert.equal(present('publicationDirector'), false);
  assert.equal(present('mediator'), false);
});

test('on this real adepem.com excerpt, the missing fields are all low-weight administrative ones', () => {
  const text = `Dénomination sociale: ADEPEM
Capital: 15.244,90 Euros
Siège social: 104 rue de Maubeuge 75010 PARIS
Immatriculation: RCS Paris B 321045395
N° TVA intracommunautaire: FR-321 045 395 00019`;
  const result = checkMandatoryLegalMentions(text);
  const missing = [...result.universal, ...result.conditional].filter((m) => !m.present);
  // None of the missing fields are the high-weight identity ones
  // (dénomination/SIRET/adresse are all present here) — every missing
  // field should be weight 2, not 5.
  assert.ok(missing.every((m) => m.weight === 2));
});

// Real bug: `\b` was shared across the whole (?:€|euros?) alternation, but
// \b only makes sense after a word character — it silently never matched
// the "€" branch at all, so "Capital: 15.244,90 €" (the actual encoding on
// a real page, once &euro; is decoded) was reported as missing even though
// "Capital: ... Euros" (the spelled-out word) worked fine.
test('checkMandatoryLegalMentions recognises "Capital : <amount> €" with the euro symbol, not just the word "Euros"', () => {
  const result = checkMandatoryLegalMentions('Capital: 15.244,90 € SIRET: 123456789. 1 rue de Paris 75001 Paris.');
  assert.equal(result.conditional.find((m) => m.key === 'capital').present, true);
});

test('"capital de : <amount> EUR" is a share capital too (momox-shop.fr)', () => {
  const capital = (text) => checkMandatoryLegalMentions(text).conditional.find((m) => m.key === 'capital').present;
  assert.equal(capital('SAS au capital de: 120.000,00 EUR'), true);
  assert.equal(capital('Un capital de confiance auprès de nos clients'), false);
});

test('extractPhysicalAddress does not bleed into the next field when there is no comma before the postal code', () => {
  const text = 'Siège social: 104 rue de Maubeuge 75010 PARIS Immatriculation: RCS Paris B 321045395';
  assert.equal(extractPhysicalAddress(text), '104 rue de Maubeuge 75010 PARIS');
});

test('summarizeSeoMeta flags missing description and multiple H1s', () => {
  const summary = summarizeSeoMeta({
    hasMetaDescription: false,
    hasCanonical: true,
    hasOgTitle: true,
    titleLength: 40,
    h1Count: 3,
    imageCount: 10,
    imagesMissingAlt: 8,
  });
  const byKey = Object.fromEntries(summary.map((s) => [s.key, s.ok]));
  assert.equal(byKey.metaDescription, false);
  assert.equal(byKey.canonical, true);
  assert.equal(byKey.singleH1, false);
  assert.equal(summary.find((s) => s.key === 'singleH1').label, 'Exactly one H1 heading (found: 3)');
});

test('summarizeSeoMeta flags a page hidden from search engines', () => {
  const base = { hasMetaDescription: true, hasCanonical: true, hasOgTitle: true, titleLength: 40, h1Count: 1, imageCount: 0, imagesMissingAlt: 0 };
  const indexable = (seo) => summarizeSeoMeta(seo).find((s) => s.key === 'indexable').ok;
  assert.equal(indexable({ ...base, noindex: true }), false);
  assert.equal(indexable(base), true);
});

test('extractPhysicalAddress accepts capitalized and uppercase street types', () => {
  assert.equal(extractPhysicalAddress('Siège : 12 Rue des Lilas, 75001 Paris.'), '12 Rue des Lilas, 75001 Paris');
  assert.equal(extractPhysicalAddress('SIÈGE : 12 RUE DES LILAS 75001 PARIS'), '12 RUE DES LILAS 75001 PARIS');
  assert.equal(extractPhysicalAddress('Siège : 3 Allée des Pins, 33000 Bordeaux'), '3 Allée des Pins, 33000 Bordeaux');
});

test('extractPhysicalAddress accepts bis/ter house numbers', () => {
  assert.equal(extractPhysicalAddress('Siège : 12 bis rue des Lilas, 75001 Paris'), '12 bis rue des Lilas, 75001 Paris');
  assert.equal(extractPhysicalAddress('Siège : 12b avenue Foch, 75016 Paris'), '12b avenue Foch, 75016 Paris');
});

test('extractPhysicalAddress still requires a capitalized city after the postal code', () => {
  assert.equal(extractPhysicalAddress('12 rue des Lilas 75001 immatriculée au RCS'), null);
});

test('stripHtmlToText decodes typographic quotes and common symbols', () => {
  assert.equal(stripHtmlToText('<p>l&rsquo;issue &ldquo;AXA&rdquo; &copy; 2026</p>'), 'l’issue “AXA” © 2026');
});

// From myareadesign.com's terms of sale (2026-11-27), an Italian shop.
const ITALIAN_SELLER = "Les Conditions Générales de Vente suivantes ont comme thème les achats des produits effectués sur le site www.myareadesign.com appartenant à I Fasano S.r.l. unipersonale - Via A. De Gasperi, 58 - 70015 Noci (BA) Italy - N° TVA 07552990728 (ci-dessous appelé I Fasano S.r.l. unipersonale).";

test('a seller elsewhere in the EU is recognised by its legal form, address and VAT number', () => {
  const present = (text) => Object.fromEntries(
    Object.values(checkMandatoryLegalMentions(text)).filter(Array.isArray).flat().map((m) => [m.key, m.present]),
  );
  const fields = present(ITALIAN_SELLER);
  assert.equal(fields.legalForm, true);
  assert.equal(fields.address, true);
  assert.equal(fields.siren, true);
  assert.equal(fields.vat, true);
  assert.equal(extractPhysicalAddress(ITALIAN_SELLER), '70015 Noci (BA) Italy');
  assert.equal(extractPhysicalAddress('Musterstraße 5, 10115 Berlin, Germany'), '10115 Berlin, Germany');
});

test('a country written in capitals still makes an EU address (momox-shop.fr)', () => {
  const text = 'momox SE. Siège social: Schreiberhauer Straße 30, 10317 Berlin, ALLEMAGNE. N° de TVA intracommunautaire : DE266608643';
  assert.equal(extractPhysicalAddress(text), '10317 Berlin, ALLEMAGNE');
  const siren = checkMandatoryLegalMentions(text).universal.find((m) => m.key === 'siren').present;
  assert.equal(siren, true);
});

test('a VAT number alone, or with a French or no address, does not stand in for a SIREN', () => {
  const fields = (text) => Object.fromEntries(
    Object.values(checkMandatoryLegalMentions(text)).filter(Array.isArray).flat().map((m) => [m.key, m.present]),
  );
  assert.equal(fields('Vendeur : Shop Ltd, VAT number: 12345678901').siren, false);
  assert.equal(fields('TVA : FR12345678901, 12 rue des Lilas, 75001 Paris').siren, false);
  assert.equal(fields('Siège : 75001 Paris, France. P.IVA 07552990728').siren, false);
});

test('ordinary words are not foreign company forms', () => {
  const legalForm = (text) => checkMandatoryLegalMentions(text).universal.find((m) => m.key === 'legalForm').present;
  assert.equal(legalForm('Profitez de notre spa et de sa piscine.'), false);
  assert.equal(legalForm('Vendu par Area Design GmbH.'), true);
  assert.equal(legalForm('Exemple S.p.A., Milano'), true);
});

test('"Conditions de vente", "Termes et conditions" and a bare "Privacy" are legal links', () => {
  // From myareadesign.com's footer (2026-11-27).
  const links = [
    { text: '> Privacy', href: 'https://www.myareadesign.com/privacy-fr' },
    { text: 'Paiement Sécurisé', href: 'https://www.myareadesign.com/termes-et-conditions#top04' },
    { text: '> Conditions de vente', href: 'https://www.myareadesign.com/termes-et-conditions' },
  ];
  assert.deepEqual(findLegalLinks(links, 'myareadesign.com').map((l) => l.href), [
    'https://www.myareadesign.com/termes-et-conditions',
    'https://www.myareadesign.com/privacy-fr',
  ]);
  assert.equal(findLegalLinks([{ text: 'Termes et conditions', href: 'https://shop.it/t' }], 'shop.it').length, 1);
  assert.equal(findLegalLinks([{ text: 'Your privacy choices', href: 'https://shop.it/#consent' }], 'shop.it').length, 0);
  assert.equal(pageLooksLikeOwnLegalDocument(null, 'https://www.myareadesign.com/termes-et-conditions'), true);
});

test('a street written the English way is an address, ordinary numbers are not', () => {
  assert.equal(extractPhysicalAddress('Propriétaire : Mario Boutique – 87-105 Chatham Road, Flat/RM 9 4/F, Kowloon, Hong Kong'), '87-105 Chatham Road');
  assert.equal(extractPhysicalAddress('Acme Co., 350 Fifth Avenue, New York, NY 10118'), '350 Fifth Avenue');
  assert.equal(extractPhysicalAddress('Livraison en 3 à 5 jours, 30 jours pour changer d’avis.'), null);
  assert.equal(extractPhysicalAddress('Over 10 Happy Customers love our products'), null);
});
