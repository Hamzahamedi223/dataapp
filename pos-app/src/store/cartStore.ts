import { create } from 'zustand';
import { computeCartTotals, applyPromotionsToLines } from '../../shared/calc';
import type { CartLine, CartTotals, Promotion } from '../../shared/types';

interface CartState {
  lines: CartLine[];
  overallDiscountPct: number;
  customerId: number | null;
  customerDiscountPct: number;
  promotions: Promotion[];
  totals: CartTotals;
  addProduct: (
    product: {
      id: number;
      sku: string;
      name: string;
      selling_price: number;
      promo_price: number | null;
      vat_rate: number;
      stock_qty: number;
      display_image_url?: string | null;
      primary_category_id?: number | null;
      is_weighted?: number;
      unit_label?: string;
    },
    qty?: number
  ) => void;
  setQty: (productId: number, qty: number) => void;
  removeLine: (productId: number) => void;
  setLineDiscountPct: (productId: number, pct: number) => void;
  setLineDiscountAmount: (productId: number, amount: number) => void;
  setOverallDiscountPct: (pct: number) => void;
  setCustomerId: (id: number | null, discountPct?: number) => void;
  setPromotions: (promotions: Promotion[]) => void;
  loadLines: (lines: CartLine[]) => void;
  clear: () => void;
}

function recompute(lines: CartLine[], promotions: Promotion[], overallDiscountPct: number, customerDiscountPct: number) {
  const withPromos = applyPromotionsToLines(lines, promotions);
  const totals = computeCartTotals(withPromos, Math.min(95, overallDiscountPct + customerDiscountPct));
  return { lines: withPromos, totals };
}

export const useCartStore = create<CartState>((set, get) => ({
  lines: [],
  overallDiscountPct: 0,
  customerId: null,
  customerDiscountPct: 0,
  promotions: [],
  totals: { subtotal: 0, discountTotal: 0, vatTotal: 0, grandTotal: 0 },

  addProduct: (product, qty = 1) => {
    const lines = [...get().lines];
    const idx = lines.findIndex((l) => l.product_id === product.id);
    if (idx >= 0) {
      lines[idx] = { ...lines[idx], qty: lines[idx].qty + qty };
    } else {
      lines.push({
        product_id: product.id,
        sku: product.sku,
        name: product.name,
        qty,
        unit_price: product.promo_price ?? product.selling_price,
        vat_rate: product.vat_rate,
        line_discount_pct: 0,
        line_discount_amount: 0,
        stock_qty: product.stock_qty,
        image_url: product.display_image_url ?? null,
        primary_category_id: product.primary_category_id ?? null,
        is_weighted: product.is_weighted ?? 0,
        unit_label: product.unit_label ?? 'unité',
      });
    }
    const { lines: recomputed, totals } = recompute(lines, get().promotions, get().overallDiscountPct, get().customerDiscountPct);
    set({ lines: recomputed, totals });
  },

  setQty: (productId, qty) => {
    const lines = get()
      .lines.map((l) => (l.product_id === productId ? { ...l, qty: Math.max(0, qty) } : l))
      .filter((l) => l.qty > 0);
    const { lines: recomputed, totals } = recompute(lines, get().promotions, get().overallDiscountPct, get().customerDiscountPct);
    set({ lines: recomputed, totals });
  },

  removeLine: (productId) => {
    const lines = get().lines.filter((l) => l.product_id !== productId);
    const { lines: recomputed, totals } = recompute(lines, get().promotions, get().overallDiscountPct, get().customerDiscountPct);
    set({ lines: recomputed, totals });
  },

  setLineDiscountPct: (productId, pct) => {
    const lines = get().lines.map((l) => (l.product_id === productId ? { ...l, line_discount_pct: pct } : l));
    const { lines: recomputed, totals } = recompute(lines, get().promotions, get().overallDiscountPct, get().customerDiscountPct);
    set({ lines: recomputed, totals });
  },

  setLineDiscountAmount: (productId, amount) => {
    const lines = get().lines.map((l) => (l.product_id === productId ? { ...l, line_discount_amount: amount } : l));
    const { lines: recomputed, totals } = recompute(lines, get().promotions, get().overallDiscountPct, get().customerDiscountPct);
    set({ lines: recomputed, totals });
  },

  setOverallDiscountPct: (pct) => {
    const { lines: recomputed, totals } = recompute(get().lines, get().promotions, pct, get().customerDiscountPct);
    set({ overallDiscountPct: pct, lines: recomputed, totals });
  },

  setCustomerId: (id, discountPct = 0) => {
    const { lines: recomputed, totals } = recompute(get().lines, get().promotions, get().overallDiscountPct, id ? discountPct : 0);
    set({ customerId: id, customerDiscountPct: id ? discountPct : 0, lines: recomputed, totals });
  },

  setPromotions: (promotions) => {
    const { lines: recomputed, totals } = recompute(get().lines, promotions, get().overallDiscountPct, get().customerDiscountPct);
    set({ promotions, lines: recomputed, totals });
  },

  loadLines: (lines) => {
    const { lines: recomputed, totals } = recompute(lines, get().promotions, get().overallDiscountPct, get().customerDiscountPct);
    set({ lines: recomputed, totals });
  },

  clear: () =>
    set({
      lines: [],
      overallDiscountPct: 0,
      customerId: null,
      customerDiscountPct: 0,
      totals: { subtotal: 0, discountTotal: 0, vatTotal: 0, grandTotal: 0 },
    }),
}));
