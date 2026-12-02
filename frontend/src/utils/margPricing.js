/**
 * Recover exact strip MRP when MARG's 2-decimal unit MRP introduces rounding drift
 * (e.g. ₹70 / 15 = 4.6667 -> MARG sends 4.67 -> 4.67 * 15 = 70.05 -> recovers 70).
 */
export const calcStripMrp = (unitMrp, packSize) => {
    const unit = Number(unitMrp) || 0;
    const pack = Number(packSize) || 1;
    if (pack <= 1 || unit <= 0) return unit;

    const raw = Number((unit * pack).toFixed(2));
    const roundedInt = Math.round(raw);
    const maxDrift = 0.005 * pack + 1e-6;
    if (
        Math.abs(raw - roundedInt) <= maxDrift &&
        Number((roundedInt / pack).toFixed(2)) === Number(unit.toFixed(2))
    ) {
        return roundedInt;
    }
    return raw;
};
