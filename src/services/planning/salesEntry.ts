/**
 * Sales Projections on screen (as in the prototype): volume and sell price per plant (profit center) × product ×
 * month, on tabs Emulsion (gal) / Asphalt (ton) / Polymer (ton). It reads and writes the same volume file and price
 * deck as Volume & Price: submitting saves a new current volume upload and price upload for the year.
 *
 * ASSUMED: a product's tab comes from its product line (or its unit): EMUL… or GAL → Emulsion, POLY… → Polymer,
 * anything else → Asphalt.
 */
import type { PriceRow, ProductDef, VolumeRow } from './drivers';
import type { Series } from './history';

export type SalesTab = 'emulsion' | 'asphalt' | 'polymer';
export const SALES_TABS: { key: SalesTab; label: string; uom: string }[] = [
  { key: 'emulsion', label: 'Emulsion (gal)', uom: 'gal' },
  { key: 'asphalt', label: 'Asphalt (ton)', uom: 'ton' },
  { key: 'polymer', label: 'Polymer (ton)', uom: 'ton' },
];

export function tabOf(p: Pick<ProductDef, 'productLine' | 'baseUom'>): SalesTab {
  const line = (p.productLine ?? '').toUpperCase();
  if (line.startsWith('EMUL') || (!line && p.baseUom.toUpperCase() === 'GAL')) return 'emulsion';
  if (line.startsWith('POLY')) return 'polymer';
  return 'asphalt';
}

export interface SalesRow {
  companyCode: string;
  profitCenter: string;
  productCode: string;
  uom: string;
  volume: Series;
  /** Sell price per unit; null = no price for the month. */
  price: (number | null)[];
}

export const salesKey = (r: Pick<SalesRow, 'companyCode' | 'profitCenter' | 'productCode'>) => `${r.companyCode}|${r.profitCenter}|${r.productCode.toUpperCase()}`;

/** The grid from a volume file and a price deck: one row per volume row, priced at its profit center's (else the company's) SELL price. */
export function salesGrid(volume: VolumeRow[], prices: PriceRow[]): SalesRow[] {
  const sell = prices.filter((p) => p.priceType === 'SELL');
  const priceOf = (v: VolumeRow) =>
    sell.find((p) => p.companyCode === v.companyCode && p.profitCenter === v.profitCenter && p.productCode.toUpperCase() === v.productCode.toUpperCase())?.values ??
    sell.find((p) => p.companyCode === v.companyCode && !p.profitCenter && p.productCode.toUpperCase() === v.productCode.toUpperCase())?.values ??
    Array.from({ length: 12 }, () => null);
  return volume.map((v) => ({ companyCode: v.companyCode, profitCenter: v.profitCenter, productCode: v.productCode.toUpperCase(), uom: v.uom, volume: [...v.values], price: [...priceOf(v)] }));
}

/**
 * The grid back as a volume file and price deck. Volume rows of products not on the grid are kept as they were;
 * the deck keeps COST rows and company-level SELL rows, and gets a profit-center SELL row per grid row with prices.
 */
export function salesUploads(grid: SalesRow[], volume: VolumeRow[], prices: PriceRow[]): { volume: VolumeRow[]; prices: PriceRow[] } {
  const keys = new Set(grid.map(salesKey));
  const vol: VolumeRow[] = [
    ...volume.filter((v) => !keys.has(salesKey(v))),
    ...grid.filter((g) => g.volume.some((x) => x !== 0)).map((g) => ({ companyCode: g.companyCode, profitCenter: g.profitCenter, productCode: g.productCode, uom: g.uom, values: g.volume })),
  ];
  const deck: PriceRow[] = [
    ...prices.filter((p) => p.priceType !== 'SELL' || !p.profitCenter || !keys.has(salesKey({ ...p, profitCenter: p.profitCenter }))),
    ...grid
      .filter((g) => g.price.some((x) => x !== null))
      .map((g) => ({ companyCode: g.companyCode, profitCenter: g.profitCenter, productCode: g.productCode, uom: g.uom, priceType: 'SELL' as const, currency: 'USD', values: g.price })),
  ];
  return { volume: vol, prices: deck };
}
