import { useLayoutEffect, useRef } from 'react';
import type { Category } from './categories';
import { isDefault } from './categories';
import type { Language } from './timer';
import { insightCopy, type InsightCopy } from './insight-copy';

export function categoryName(id: string | undefined, categories: Category[], t: InsightCopy) {
  const category = categories.find(item => item.id === id);
  if (!category) return t.uncategorized;
  return isDefault(category.id) ? t[category.id as 'work' | 'learning' | 'reading' | 'personal' | 'other'] : category.name;
}

export function CategorySelect({ categories, value, change, language, includeArchived = false, all = false, label }: {
  categories: Category[]; value: string; change(value: string): void; language: Language;
  includeArchived?: boolean; all?: boolean; label?: string;
}) {
  const t = insightCopy[language];
  return <select aria-label={label ?? t.category} value={value} onChange={event => change(event.currentTarget.value)}>
    {all && <option value="">{t.allCategories}</option>}
    <option value={all ? '__uncategorized__' : ''}>{t.uncategorized}</option>
    {categories.filter(item => includeArchived || !item.archived || item.id === value).map(item =>
      <option key={item.id} value={item.id}>{categoryName(item.id, categories, t)}{item.archived ? ' · ' + t.archived : ''}</option>)}
  </select>;
}

export function ComposedField({ value, change, label, placeholder, search = false, disabled = false }: {
  value: string; change(value: string): void; label: string; placeholder?: string; search?: boolean; disabled?: boolean;
}) {
  const element = useRef<HTMLInputElement>(null);
  const initial = useRef(value);
  const mark = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (mark.current === undefined && element.current && element.current.value !== value) element.current.value = value;
  }, [value]);
  useLayoutEffect(() => () => {
    if (mark.current !== undefined) window.focusSpaceDesktop?.setTaskComposition(false);
  }, []);
  return <input ref={element} defaultValue={initial.current} disabled={disabled} type={search ? 'search' : 'text'} aria-label={label}
    placeholder={placeholder} onInput={event => {
      if (mark.current === undefined && !(event.nativeEvent as InputEvent).isComposing) change(event.currentTarget.value);
    }} onCompositionStart={event => {
      mark.current = event.currentTarget.value;
      window.focusSpaceDesktop?.setTaskComposition(true);
    }} onCompositionEnd={event => {
      const field = event.currentTarget;
      const prior = mark.current;
      const cancelled = event.data === '';
      queueMicrotask(() => {
        if (mark.current !== prior || field !== element.current) return;
        mark.current = undefined;
        window.focusSpaceDesktop?.setTaskComposition(false);
        if (cancelled && prior !== undefined) field.value = prior;
        else change(field.value);
      });
    }} onKeyDown={event => {
      if (mark.current !== undefined || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) event.stopPropagation();
    }} />;
}
