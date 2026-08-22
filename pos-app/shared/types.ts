export type UserRole = 'admin' | 'manager' | 'cashier';

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  active: number;
}

export interface Category {
  id: number;
  name: string;
  parent_id: number | null;
}

export interface Supplier {
  id: number;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  is_derived_from_brand: number;
}

export type ProductStatus = 'active' | 'inactive' | 'needs_price' | 'discontinued';

export interface Product {
  id: number;
  sku: string;
  reference: string | null;
  name: string;
  description: string | null;
  full_description: string | null;
  primary_category_id: number | null;
  category_name?: string;
  supplier_id: number | null;
  brand: string | null;
  selling_price: number;
  promo_price: number | null;
  purchase_price: number | null;
  vat_rate: number;
  stock_qty: number;
  stock_estimated: number;
  min_stock: number;
  status: ProductStatus;
  image_url: string | null;
  rating: number | null;
  source_link: string | null;
  is_weighted: number;
  unit_label: string;
  qr_data: string | null;
}

export interface SkuHistoryEntry {
  id: number;
  product_id: number;
  old_sku: string;
  new_sku: string;
  reason: string | null;
  user_id: number | null;
  user_name?: string;
  created_at: string;
}

export type PriceField = 'selling_price' | 'purchase_price' | 'promo_price';

export interface PriceHistoryEntry {
  id: number;
  product_id: number;
  field: PriceField;
  old_value: number | null;
  new_value: number | null;
  user_id: number | null;
  user_name?: string;
  created_at: string;
}

export type PurchaseOrderStatus = 'draft' | 'ordered' | 'partially_received' | 'received' | 'cancelled';

export interface PurchaseOrder {
  id: number;
  po_number: string;
  supplier_id: number;
  status: PurchaseOrderStatus;
  notes: string | null;
  user_id: number | null;
  created_at: string;
  ordered_at: string | null;
  received_at: string | null;
}

export interface PurchaseOrderLine {
  id: number;
  purchase_order_id: number;
  product_id: number;
  product_name: string;
  sku: string;
  qty_ordered: number;
  qty_received: number;
  unit_cost: number;
}

export interface ProductImage {
  id: number;
  product_id: number;
  url: string;
  local_path: string | null;
  position: number;
}

export interface CartLine {
  product_id: number;
  sku: string;
  name: string;
  qty: number;
  unit_price: number;
  vat_rate: number;
  line_discount_pct: number;
  line_discount_amount: number;
  stock_qty: number;
  image_url?: string | null;
  primary_category_id?: number | null;
  is_weighted?: number;
  unit_label?: string;
  /** Auto-applied promotion discount, computed separately from the cashier's manual line_discount_*. */
  promo_discount_amount?: number;
  promo_label?: string | null;
}

export interface CartTotals {
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  grandTotal: number;
}

export type PaymentMethod = 'cash' | 'card' | 'other';

export interface PaymentInput {
  method: PaymentMethod;
  amount: number;
  amount_received?: number;
}

export interface CompleteSaleInput {
  lines: CartLine[];
  payments: PaymentInput[];
  customer_id?: number | null;
  session_id: number;
  user_id: number;
  register_id: number;
  idempotency_key: string;
  overall_discount_pct?: number;
}

export type SaleStatus = 'suspended' | 'completed' | 'cancelled' | 'refunded' | 'partially_refunded';

export interface Sale {
  id: number;
  sale_number: string;
  session_id: number | null;
  user_id: number;
  customer_id: number | null;
  register_id: number | null;
  status: SaleStatus;
  subtotal: number;
  discount_total: number;
  vat_total: number;
  grand_total: number;
  created_at: string;
  completed_at: string | null;
}

export interface SaleLine {
  id: number;
  sale_id: number;
  product_id: number;
  product_name: string;
  sku: string;
  qty: number;
  unit_price: number;
  line_discount_pct: number;
  line_discount_amount: number;
  vat_rate: number;
  vat_amount: number;
  line_total: number;
  returned_qty: number;
}

export interface Payment {
  id: number;
  sale_id: number;
  method: PaymentMethod;
  amount: number;
  amount_received: number | null;
  change_given: number | null;
}

export interface Customer {
  id: number;
  full_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  loyalty_points: number;
  discount_rate: number;
  credit_balance: number;
  notes: string | null;
}

export interface CashSession {
  id: number;
  register_id: number;
  user_id: number;
  opened_at: string;
  closed_at: string | null;
  opening_amount: number;
  expected_cash: number | null;
  actual_cash: number | null;
  cash_difference: number | null;
  status: 'open' | 'closed';
}

export interface StockMovement {
  id: number;
  product_id: number;
  type: 'sale' | 'refund' | 'adjustment' | 'initial_import' | 'count' | 'received';
  qty_change: number;
  qty_after: number;
  reference_type: string | null;
  reference_id: number | null;
  user_id: number | null;
  notes: string | null;
  created_at: string;
}

export interface RefundLineInput {
  sale_line_id: number;
  qty: number;
}

export interface CreateRefundInput {
  sale_id: number;
  lines: RefundLineInput[];
  reason: string;
  user_id: number;
  session_id: number;
}

export type PromotionType = 'percentage' | 'fixed' | 'fixed_price' | 'quantity_price' | 'buy_x_get_y' | 'category';

export interface Promotion {
  id: number;
  name: string;
  type: PromotionType;
  value: number | null;
  buy_qty: number | null;
  get_qty: number | null;
  product_id: number | null;
  category_id: number | null;
  starts_at: string | null;
  ends_at: string | null;
  active: number;
}

export const PERMISSIONS: Record<string, UserRole[]> = {
  'sale.refund': ['admin', 'manager'],
  'sale.cancel': ['admin', 'manager'],
  'sale.discount.large': ['admin', 'manager'],
  'product.price.change': ['admin', 'manager'],
  'product.delete': ['admin', 'manager'],
  'product.sku.change': ['admin', 'manager'],
  'supplier.manage': ['admin', 'manager'],
  'purchase.manage': ['admin', 'manager'],
  'stock.adjust': ['admin', 'manager'],
  'cash.session.open': ['admin', 'manager', 'cashier'],
  'cash.session.close': ['admin', 'manager', 'cashier'],
  'cash.movement': ['admin', 'manager'],
  'user.manage': ['admin'],
  'reports.view': ['admin', 'manager'],
  'settings.manage': ['admin'],
  'promotion.manage': ['admin', 'manager'],
  'product.import': ['admin', 'manager'],
  'audit.view': ['admin', 'manager'],
  'sale.cancel.completed': ['admin', 'manager'],
};

export function hasPermission(role: UserRole, permission: keyof typeof PERMISSIONS): boolean {
  return PERMISSIONS[permission]?.includes(role) ?? false;
}

export const LARGE_DISCOUNT_THRESHOLD_PCT = 20;
