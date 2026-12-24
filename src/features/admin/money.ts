/** AI cost is recorded in millionths of a US dollar. */
export const formatMicroUsd = (micro: number) => `$${(micro / 1_000_000).toFixed(micro > 0 && micro < 10_000 ? 4 : 2)}`;
