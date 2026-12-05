// Design fee calculation. Pure function, no DOM.
//
//   fee = base + perPoint × points   (AMD per m²)
//
// To change prices, edit PRICING below. Each item counts once, whichever "yes" option is chosen.
// Building type, budget, floors, roof and areas do NOT affect the fee.

export const PRICING = {
  base: 5000,
  perPoint: 1000,
  items: [
    { id: 'pool', points: 2, yes: ['outdoor', 'indoor'] },     // screen 16
    { id: 'terrace', points: 1, yes: ['yard', 'roof'] },      // screen 17
    { id: 'garage', points: 1, yes: ['one', 'two'] },         // screen 15
    { id: 'windows', points: 1, yes: ['yes'] }                // screen 14
  ],
  unknownValue: 'unknown'
};

// Returns { points, fee, startingFrom, counted, uncertain }.
// startingFrom is true when any pricing question was answered "I don't know yet":
// then only the "yes" answers are counted and the fee is shown as "starting from".
export function calculateFee(answers, rules = PRICING) {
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
    startingFrom: uncertain.length > 0,
    counted,
    uncertain
  };
}
