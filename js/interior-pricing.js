// Interior design estimate, calculated in the visitor's browser. Pure function, no DOM, no network.
//
// S = area in m². Rates and intermediate values are not rounded; only the final totals are
// rounded to the nearest 1000 AMD.
//   i1: rate = 8000 + 12000 / (1 + (S / 30)³), total = S × rate
//   i2: rate = 9000 + 16000 / (1 + (S / 40)³), total = S × rate
//   i3: S × 20000 – S × 35000
//   i4: S × 30000 – S × 50000
// i3 and i4 are counted in whole hundredths of a m² with integers (e.g. at 50 000 AMD/m² each
// hundredth is 500 AMD), so the half-up rounding is exact and float errors cannot move a total.

export const ROUND_TO = 1000;

const PACKAGES = {
  i1: (S) => [S * (8000 + 12000 / (1 + Math.pow(S / 30, 3)))],
  i2: (S) => [S * (9000 + 16000 / (1 + Math.pow(S / 40, 3)))],
  i3: (S) => [S * 20000, S * 35000],
  i4: (S) => [S * 30000, S * 50000]
};

export const roundTotal = (n) => Math.round(n / ROUND_TO) * ROUND_TO;

// AMD per m² of the packages priced as S × rate (both bounds); the same rates as in PACKAGES.
const LINEAR_RATES = { i3: [20000, 35000], i4: [30000, 50000] };

// Exact S × rate rounded half-up to 1000 AMD, for S given in hundredths of a m² and a rate divisible by 100.
const exactLinearTotal = (hundredths, rate) => Math.floor((hundredths * (rate / 100) + ROUND_TO / 2) / ROUND_TO) * ROUND_TO;

// Unrounded totals for a package: [total] or [totalMin, totalMax]. null for an invalid area or package.
export function interiorRaw(areaM2, pkg) {
  const S = Number(areaM2);
  const calc = Object.prototype.hasOwnProperty.call(PACKAGES, pkg) ? PACKAGES[pkg] : null;
  if (!calc || !Number.isFinite(S) || S <= 0) return null;
  return calc(S);
}

// { total, totalMax } (totalMax is null for i1 and i2), or null for an invalid area or package.
export function interiorEstimate(areaM2, pkg) {
  const raw = interiorRaw(areaM2, pkg);
  if (!raw) return null;
  if (Object.prototype.hasOwnProperty.call(LINEAR_RATES, pkg)) {
    const hundredths = Math.round(Number(areaM2) * 100);
    const [min, max] = LINEAR_RATES[pkg].map((rate) => exactLinearTotal(hundredths, rate));
    return { total: min, totalMax: max };
  }
  return { total: roundTotal(raw[0]), totalMax: raw.length > 1 ? roundTotal(raw[1]) : null };
}
