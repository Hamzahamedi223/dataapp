export interface ShortcutMap {
  search: string;
  customer: string;
  payment: string;
  complete: string;
  suspend: string;
  removeLine: string;
  cancel: string;
}

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  search: 'F2',
  customer: 'F4',
  payment: 'F8',
  complete: 'F10',
  suspend: 'F9',
  removeLine: 'Delete',
  cancel: 'Escape',
};

export const SHORTCUT_LABELS: Record<keyof ShortcutMap, string> = {
  search: 'Recherche produit',
  customer: 'Choisir un client',
  payment: 'Ouvrir le paiement',
  complete: 'Finaliser la vente',
  suspend: 'Suspendre la vente',
  removeLine: "Supprimer la ligne sélectionnée",
  cancel: 'Annuler / fermer',
};

/** Parses the `shortcuts` settings key (JSON) with a safe fallback to defaults. */
export function loadShortcuts(raw: string | undefined | null): ShortcutMap {
  if (!raw) return DEFAULT_SHORTCUTS;
  try {
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SHORTCUTS, ...parsed };
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}
