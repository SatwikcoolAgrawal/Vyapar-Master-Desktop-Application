// Floating point turns 1.005 x 10100 into 10150.499..., so noise past 15 digits is dropped before rounding.
const lineTotalPaise = (quantity, unitPricePaise) => Math.round(Number((quantity * unitPricePaise).toPrecision(15)));

module.exports = { lineTotalPaise };
