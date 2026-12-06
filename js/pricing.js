// Design fee calculation. Pure function, no DOM.
//
//   fee = base + perPoint × points   (AMD per m²)
//
// To change prices, edit PRICING below. Each item counts once, whichever "yes" option is chosen.
// Budget, floors, roof and areas do NOT affect the fee. Building type only does through 'ranges'.

export const PRICING = {
  base: 5000,
  perPoint: 1000,
  items: [
    { id: 'pool', points: 2, yes: ['outdoor', 'indoor'] },     // screen 16
    { id: 'terrace', points: 1, yes: ['yard', 'roof'] },      // screen 17
    { id: 'garage', points: 1, yes: ['one', 'two'] },         // screen 15 (Առանձնատուն only)
    { id: 'windows', points: 1, yes: ['yes'] }                // screen 14
  ],
  // Parking (office, business centre, hotel, restaurant, other) does not change the fee.
  unknownValue: 'unknown',
  // Building types with a fixed range instead of the calculation, shown as "starting from min–max".
  ranges: {
    other: { min: 5000, max: 10000 }
  }
};

// Returns { points, fee, feeMax, startingFrom, counted, uncertain }. feeMax is set only for a range.
// Pass answers of the current path only (flow.activeAnswers), so answers left from another type do not count.
// startingFrom is true when any pricing question was answered "I don't know yet":
// then only the "yes" answers are counted and the fee is shown as "starting from".
export function calculateFee(answers, rules = PRICING) {
  const range = answers && rules.ranges && rules.ranges[answers.type];
  if (range) {
    return { points: 0, fee: range.min, feeMax: range.max, startingFrom: true, counted: [], uncertain: [] };
  }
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
  return {
    points,
    fee: rules.base + rules.perPoint * points,
    feeMax: null,
    startingFrom: uncertain.length > 0,
    counted,
    uncertain
  };
}
