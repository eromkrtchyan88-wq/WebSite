// Design fee calculation. Pure function, no DOM.
//
// On the result page the visitor picks what they need ("Ի՞նչ է ՁԵԶ պետք։"). Each package has a
// range in AMD per m². The points from the answers place the fee inside that range:
//
//   fee = min + (max − min) × points / maxPoints      (0 points = min, all points = max)
//
// To change prices, edit PRICING below. Each item counts once, whichever "yes" option is chosen.
// Budget, floors, roof, areas and parking do NOT affect the fee.

export const PRICING = {
  items: [
    { id: 'pool', points: 2, yes: ['outdoor', 'indoor'] },     // screen 16
    { id: 'terrace', points: 1, yes: ['yard', 'roof'] },      // screen 17
    { id: 'garage', points: 1, yes: ['one', 'two'] },         // screen 15 (Առանձնատուն only)
    { id: 'windows', points: 1, yes: ['yes'] }                // screen 14
  ],
  unknownValue: 'unknown',
  // value = the option in content/questions.json → result.packages.
  // "range": true shows the whole range and ignores the points ("Դեռ չգիտեմ").
  packages: {
    concept:      { min: 3000, max: 5000 },
    architecture: { min: 5000, max: 10000 },
    full:         { min: 5000, max: 10000 },
    supervision:  { min: 10000, max: 15000 },
    unknown:      { min: 3000, max: 15000, range: true }
  },
  roundTo: 100
};

// Points from the answers: { points, maxPoints, counted, uncertain }.
// Pass answers of the current path only (flow.activeAnswers), so answers left from another type do not count.
export function countPoints(answers, rules = PRICING) {
  let points = 0;
  const counted = [];
  const uncertain = [];
  for (const item of rules.items) {
    const v = answers ? answers[item.id] : undefined;
    if (item.yes.includes(v)) {
      points += item.points;
      counted.push(item.id);
    } else if (v === rules.unknownValue) {
      uncertain.push(item.id);
    }
  }
  const maxPoints = rules.items.reduce((s, i) => s + i.points, 0);
  return { points, maxPoints, counted, uncertain };
}

// Returns null until a package is chosen, else
// { package, points, fee, feeMax, startingFrom, counted, uncertain }.
// feeMax is set only when the whole range is shown. startingFrom is true when a pricing question was
// answered "I don't know yet": then only the "yes" answers are counted and the fee is "starting from".
export function calculateFee(answers, rules = PRICING) {
  const pkgId = answers && answers.package;
  const pkg = pkgId && rules.packages[pkgId];
  if (!pkg) return null;
  const p = countPoints(answers, rules);
  if (pkg.range) {
    return { package: pkgId, ...p, fee: pkg.min, feeMax: pkg.max, startingFrom: false };
  }
  const raw = pkg.min + ((pkg.max - pkg.min) * p.points) / (p.maxPoints || 1);
  const fee = Math.round(raw / rules.roundTo) * rules.roundTo;
  return { package: pkgId, ...p, fee, feeMax: null, startingFrom: p.uncertain.length > 0 };
}
