// What the result pages show besides the questions: the gift state and the price notes.
// The result pages and the copied text both use these functions, so the screen and the copy
// always say the same thing. Pure functions, no DOM. Pass answers of the current path only
// (flow.activeAnswers).

// 'gift'       Առանձնատուն with a package that includes the interior concept: the statement and its 7 items.
// 'conditions' Առանձնատուն with no package yet or «Դեռ չգիտեմ»: only the packages that include it.
// 'none'       any other case: nothing about the gift (concept only, other types, interior).
export function giftState(content, answers) {
  const r = content.result;
  if (answers.service !== 'architecture' || !r.giftTypes.includes(answers.type)) return 'none';
  if (r.giftPackages.includes(answers.package)) return 'gift';
  const known = r.packages.options.some((o) => o.value === answers.package && o.includes);
  return known ? 'none' : 'conditions';
}

// The packages that include the gift, as content/questions.json lists them.
export function giftPackageOptions(content) {
  return content.result.packages.options.filter((o) => content.result.giftPackages.includes(o.value));
}

// The notes under the architecture fee, as i18n keys: the notes of the package, then why the rate is "from".
// price is calculateFee(...); null before a package is chosen.
export function feeNotes(content, price) {
  if (!price) return [];
  const pkg = content.result.packages.options.find((o) => o.value === price.package);
  return [...((pkg && pkg.notes) || []), ...(price.startingFrom && !price.feeMax ? ['result.noteFrom'] : [])];
}

// The notes under the interior estimate, always shown on the interior result page.
export const INTERIOR_NOTES = ['i.result.revisions', 'i.result.final'];

// The architecture total: the area of the building to be designed (answer 7, never the land plot)
// × the rate. A range gives both edges; "starting from" stays. null without a known area or a rate.
export function archTotal(answers, price) {
  const area = answers && answers.area;
  const S = area && !area.flag ? area.value : null;
  if (!price || !(price.fee > 0) || !(typeof S === 'number' && Number.isFinite(S) && S > 0)) return null;
  return { total: S * price.fee, totalMax: price.feeMax ? S * price.feeMax : null, startingFrom: price.startingFrom };
}
