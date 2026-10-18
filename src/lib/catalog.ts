interface CatalogRow {
  name: string;
  active: number;
  sort_order: number;
}

interface CatalogPatch {
  name?: string;
  active?: boolean;
  sort_order?: number;
}

export function catalogChangeAudits(entity: "category" | "lens_name", existing: CatalogRow, patch: CatalogPatch) {
  const changes: Array<{ action: string; metadata: Record<string, unknown> }> = [];
  if (patch.name !== undefined && patch.name !== existing.name) {
    changes.push({ action: `${entity}.rename`, metadata: { previous_name: existing.name, name: patch.name } });
  }
  if (patch.active !== undefined && patch.active !== (existing.active === 1)) {
    changes.push({ action: `${entity}.${patch.active ? "show" : "hide"}`, metadata: { previous_active: existing.active === 1, active: patch.active } });
  }
  if (patch.sort_order !== undefined && patch.sort_order !== existing.sort_order) {
    changes.push({ action: `${entity}.reorder`, metadata: { previous_sort_order: existing.sort_order, sort_order: patch.sort_order } });
  }
  return changes;
}
