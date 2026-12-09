import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUnfilledTemplate, findSubscriptionTerms, findPartnerDeliveryUpsell } from '../src/core/terms.js';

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

test('a paid membership with a recurring charge in a shop’s terms is found', () => {
  assert.match(findSubscriptionTerms("En validant votre première commande, vous bénéficiez d'une période d'essai de 14 jours au Club. À l'issue, votre adhésion est renouvelée automatiquement au prix de 29,90 € par mois."), /^période d'essai de 14 jours au Club\. À l'issue, votre adhésion est renouvelée automatiquement/);
  assert.match(findSubscriptionTerms('Your order includes a free trial of our VIP membership, then €39.95 per month until cancelled.'), /free trial.*€39\.95 per month/i);
  assert.ok(findSubscriptionTerms("L'abonnement est reconduit tacitement chaque mois et prélevé automatiquement sur votre carte."));
});

test('a free loyalty programme or a one-off order is not a subscription', () => {
  assert.equal(findSubscriptionTerms('Rejoignez notre programme de fidélité gratuit et cumulez des points à chaque commande.'), null);
  assert.equal(findSubscriptionTerms('Le paiement complet est requis pour la validation de votre commande. Livraison 4,90 €.'), null);
  assert.equal(findSubscriptionTerms('Abonnez-vous à notre newsletter pour recevoir nos offres.'), null);
});

test('a partner site to pay on for faster delivery is found', () => {
  assert.ok(findPartnerDeliveryUpsell('Pour une livraison plus rapide en 3 à 5 jours, vous serez redirigé vers notre site partenaire où des frais supplémentaires de 17 € vous seront demandés.'));
  assert.ok(findPartnerDeliveryUpsell('Express delivery is available through our partner website for an additional fee.'));
});

test('choosing a pick-up point on a carrier’s site is not an upsell', () => {
  assert.equal(findPartnerDeliveryUpsell('Vous serez redirigé vers le site de notre partenaire Mondial Relay pour choisir votre point relais.'), null);
  assert.equal(findPartnerDeliveryUpsell('Nos sites partenaires : Fnac, Darty.'), null);
});
