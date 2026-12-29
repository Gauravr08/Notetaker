import type { Page, Section } from "@/db/schema";
export function groupByBinder<T extends { binderId: number }>(items: T[]) {
  const groups = new Map<number, T[]>();
  for (const item of items) {
    let list = groups.get(item.binderId);
    if (!list) groups.set(item.binderId, (list = []));
    list.push(item);
  }
  return groups;
}
export function orderPagesForBinder(sections: Section[], pages: Page[]) {
  const groups = new Map(sections.map((s) => [s.id, [] as Page[]]));
  const loose: Page[] = [];
  for (const p of pages)
    (p.sectionId === null ? loose : (groups.get(p.sectionId) ?? loose)).push(p);
  return [...groups.values()].flat().concat(loose);
}
