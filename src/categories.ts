export type Category = { id: string; name: string; colour: string; archived: boolean };
export const defaults: Category[] = [
  { id: 'work', name: '', colour: '#687B61', archived: false },
  { id: 'learning', name: '', colour: '#718B99', archived: false },
  { id: 'reading', name: '', colour: '#B69C72', archived: false },
  { id: 'personal', name: '', colour: '#A18DA8', archived: false },
  { id: 'other', name: '', colour: '#9A9D96', archived: false },
];
export const validColour = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export const validCategory = (item: Category) => item && typeof item.id === 'string' && item.id.length > 0
  && typeof item.name === 'string' && (Boolean(item.name.trim()) || isDefault(item.id))
  && validColour(item.colour) && typeof item.archived === 'boolean';
export const isDefault = (id: string) => defaults.some(item => item.id === id);
export function mergeCategories(categories: Category[]) {
  const custom = new Map(categories.map(item => [item.id, item]));
  return [...defaults.map(item => ({ ...(custom.get(item.id) ?? item), name: '' })),
    ...categories.filter(item => !isDefault(item.id))];
}
