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


/**
 * Everything the terms give away, for background/legal.js.
 * @param {string|null} text
 */
export function findTermsClues(text) {
  return {
    unfilledTemplate: findUnfilledTemplate(text),
  };
}
