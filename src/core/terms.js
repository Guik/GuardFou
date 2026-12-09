// What a shop's terms give away: a template nobody filled in, a paid
// subscription hidden in a shop's conditions, and the paid "faster
// delivery" on a partner site that follows the order. Read from the legal
// pages' text (see background/legal.js).

const MAX_QUOTE = 120;

function quote(text, start, end) {
  const excerpt = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return excerpt.length > MAX_QUOTE ? `${excerpt.slice(0, MAX_QUOTE - 1)}…` : excerpt;
}

// "Ce site est exploité par" followed by nothing: the operator's name was
// never filled in (mirotte.com). What follows instead is the end of the
// sentence or the start of the next one, never a company name. Not a
// colon: "Édité par : Exemple SAS" is how legal notices list it.
const EMPTY_OPERATOR = /(?<![\wÀ-ÿ])(?:exploit[ée]e?|[ée]dit[ée]e?|g[ée]r[ée]e?|d[ée]tenue?|op[ée]r[ée]e?|appartenant)\s+(?:par|à)\s*(?=$|[.;)]|(?:toutefois|cependant|néanmoins|ce\s+site|les\s+présentes)\b)|\b(?:operated|owned|run|published)\s+by\s*(?=$|[.;)]|(?:however|this\s+(?:site|website)|these\s+terms)\b)/i;
// A field to fill in left as is: "[Nom de la société]", "{company_name}",
// "XXXXX". Not "[email protected]", which Cloudflare writes in place of
// every e-mail address it hides from robots.
const PLACEHOLDER = /\[(?:nom|name|company|soci[ée]t[ée]|entreprise|raison\s+sociale|adresse|address|siret|siren|rcs|ville|city|capital)\b[^\]\n]{0,40}\]|\{\{?\s*(?:company|shop|store|business|soci[ée]t[ée])[\w.\s]{0,30}\}\}?|\bX{4,}\b/i;

/**
 * The words of the terms left as a template, or null: an operator with no
 * name ("exploité par" and nothing after it) or a placeholder never
 * replaced. A genuine seller writes its own name in its terms.
 * @param {string|null} text
 * @returns {string|null}
 */
export function findUnfilledTemplate(text) {
  if (!text) return null;
  const empty = text.match(EMPTY_OPERATOR);
  if (empty) return quote(text, Math.max(empty.index - 60, 0), empty.index + empty[0].length).replace(/^\S*\s/, '');
  const placeholder = text.match(PLACEHOLDER);
  if (placeholder) return quote(text, placeholder.index, placeholder.index + placeholder[0].length);
  return null;
}

// A paid membership in a shop's terms: the word for it, and a recurring
// charge close by. A free loyalty programme has no recurring price.
const SUBSCRIPTION = /abonnement|adh[ée]sion|membre\s+(?:premium|vip|privil[eè]ge)|club\s+(?:premium|vip|privil[eè]ge|membre)|membership|subscription|p[ée]riode\s+d['’]\s*essai|essai\s+gratuit|free\s+trial|trial\s+period/gi;
const RECURRING_CHARGE = /(?:\d+(?:[.,]\d{1,2})?\s*(?:€|eur(?:os?)?\b)|(?:€|\$|£)\s*\d+(?:[.,]\d{1,2})?)\s*(?:\/|par|per|a|every|chaque|tous\s+les|toutes\s+les)\s*(?:mois|semaines?|ans?|ann[ée]es?|month|week|year)|(?:mensuel(?:le)?s?|monthly)\s+(?:de\s+)?\d+(?:[.,]\d{1,2})?\s*(?:€|eur)|renouvel\w*\s+(?:automatiquement|tacitement)|tacite\s+reconduction|reconduit\w*\s+tacitement|pr[ée]l[eè]v\w+\s+(?:automatique\w*|mensuel\w*|chaque\s+mois|tous\s+les\s+mois)|automatically\s+renew\w*|recurring\s+(?:charge|payment|billing)|billed\s+(?:monthly|every\s+month)/i;
const SUBSCRIPTION_WINDOW = 300;

/**
 * The passage where a shop's terms announce a paid subscription or
 * membership with a recurring charge, or null. Shops selling one-off items
 * have no reason to; sites that take a membership fee after a cheap first
 * order have to write it somewhere.
 * @param {string|null} text
 * @returns {string|null}
 */
export function findSubscriptionTerms(text) {
  if (!text) return null;
  for (const match of text.matchAll(SUBSCRIPTION)) {
    const start = Math.max(match.index - SUBSCRIPTION_WINDOW, 0);
    const window = text.slice(start, match.index + match[0].length + SUBSCRIPTION_WINDOW);
    const charge = window.match(RECURRING_CHARGE);
    if (!charge) continue;
    const chargeAt = start + charge.index;
    return quote(text, Math.min(match.index, chargeAt), Math.max(match.index + match[0].length, chargeAt + charge[0].length));
  }
  return null;
}

// Another site to pay on for a faster delivery, after the order: the
// second half of a known scam. Choosing a pick-up point on a carrier's
// site is no such thing, so it takes the partner site, delivery, speed and
// money all in the same passage.
const PARTNER_SITE = /sites?\s+(?:web\s+|internet\s+)?partenaires?|plateformes?\s+partenaires?|boutiques?\s+partenaires?|partner\s+(?:site|website|store|platform)s?|redirig[ée]e?s?\s+vers\s+(?:un|une|le|la|notre|nos)\s+(?:site|plateforme|partenaire)|redirected\s+to\s+(?:a|our|the)\s+partner/gi;
const DELIVERY = /livr|exp[ée]di|achemin|deliver|ship/i;
const SPEED = /rapide|express|prioritaire|plus\s+t[ôo]t|en\s+\d+\s*(?:à|-|–)\s*\d+\s*jours|faster|priority|expedited/i;
const MONEY = /pay|r[ée]gl|suppl[ée]ment|frais|co[uû]t|tarif|\bfees?\b|\bcharge|\bcost|\bprice|\d\s*€|€\s*\d|\beur\b/i;
const PARTNER_WINDOW = 250;

/**
 * The passage where the terms send the buyer to a partner site to pay for
 * a faster delivery, or null.
 * @param {string|null} text
 * @returns {string|null}
 */
export function findPartnerDeliveryUpsell(text) {
  if (!text) return null;
  for (const match of text.matchAll(PARTNER_SITE)) {
    const start = Math.max(match.index - PARTNER_WINDOW, 0);
    const window = text.slice(start, match.index + match[0].length + PARTNER_WINDOW);
    if (DELIVERY.test(window) && SPEED.test(window) && MONEY.test(window)) {
      return quote(text, Math.max(match.index - 60, 0), match.index + match[0].length + 60).replace(/^\S*\s/, '');
    }
  }
  return null;
}

/**
 * Everything the terms give away, for background/legal.js.
 * @param {string|null} text
 */
export function findTermsClues(text) {
  return {
    unfilledTemplate: findUnfilledTemplate(text),
    subscription: findSubscriptionTerms(text),
    partnerDelivery: findPartnerDeliveryUpsell(text),
  };
}
