/**
 * MARG Unit 2nd returns the exact strip/pack MRP directly in `MRP`,
 * so we must NOT multiply by `packSize` again.
 */
export const calcStripMrp = (unitMrp, _packSize) => {
    const mrp = Number(unitMrp) || 0;
    return mrp > 0 ? Number(mrp.toFixed(2)) : 0;
};
