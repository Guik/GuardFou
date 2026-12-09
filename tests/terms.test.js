import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUnfilledTemplate } from '../src/core/terms.js';

// From mirotte.com's terms of use (2026-12-09), as the page's text reads.
const MIROTTE_TERMS = '1. Informations Générales Ce site web accessible à l’adresse mirotte.com est exploité par Toutefois, l’utilisation de ce site est régie par les présentes Conditions d’Utilisation.';

test('an operator left without a name is an unfilled template', () => {
  assert.equal(findUnfilledTemplate(MIROTTE_TERMS), 'Ce site web accessible à l’adresse mirotte.com est exploité par');
  assert.match(findUnfilledTemplate('This website is operated by . These terms apply to all orders.'), /operated by$/);
  assert.match(findUnfilledTemplate('Le site est édité par.'), /édité par$/);
});

test('a placeholder never replaced is an unfilled template', () => {
  assert.equal(findUnfilledTemplate('Le site est édité par [Nom de la société], au capital de 1 000 €.'), '[Nom de la société]');
  assert.equal(findUnfilledTemplate('Operated by {{company_name}}.'), '{{company_name}}');
  assert.equal(findUnfilledTemplate('SIRET : XXXXXXXXXXXXXX'), 'XXXXXXXXXXXXXX');
});

test('a named operator, a listed one or an e-mail hidden by Cloudflare is not a template', () => {
  assert.equal(findUnfilledTemplate('Ce site est exploité par Exemple SAS, 12 rue des Lilas, 75001 Paris.'), null);
  assert.equal(findUnfilledTemplate('Édité par : Exemple SAS. Hébergé par : OVH.'), null);
  assert.equal(findUnfilledTemplate('Contact : [email protected]'), null);
  assert.equal(findUnfilledTemplate('Le paiement est géré par notre prestataire Stripe.'), null);
  assert.equal(findUnfilledTemplate(null), null);
});

