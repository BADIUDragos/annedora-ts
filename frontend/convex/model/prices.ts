// Quebec sales tax: GST 5% plus QST 9.975%.
export const taxRate = 0.14975;
export const shippingCents = 1_500;
export const freeShippingFromCents = 10_000;

export type Option = "Shipping" | "Pick-up";

export interface Line {
  priceCents: number;
  quantity: number;
  collectsTax: boolean;
}

// Tax is on every taxed unit and on shipping, rounded once to the cent.
export const priceOrder = (lines: Line[], option: Option) => {
  const subtotalCents = lines.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
  const taxedCents = lines.reduce((sum, line) => sum + (line.collectsTax ? line.priceCents * line.quantity : 0), 0);
  const shipping = option === "Shipping" && subtotalCents < freeShippingFromCents ? shippingCents : 0;
  const taxCents = Math.round((taxedCents + shipping) * taxRate);
  return {
    subtotalCents,
    taxCents,
    shippingCents: shipping,
    totalCents: subtotalCents + taxCents + shipping,
  };
};
