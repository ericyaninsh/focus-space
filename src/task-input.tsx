import { useEffect, useLayoutEffect, useRef } from 'react';
import { Icon } from './components';
import { dispatch, getSnapshot } from './store';
import { limitTask } from './task-text';

export function TaskInput({ label, value }: { label: string; value: string }) {
  const input = useRef<HTMLInputElement>(null);
  const initialValue = useRef(value);
  const composition = useRef<{ text: string; start: number | null; end: number | null } | undefined>(undefined);
  const pending = useRef<{ text: string } | undefined>(undefined);

  function updateInput(element: HTMLInputElement, text: string) {
    if (element.value !== text) element.value = text;
  }

  useLayoutEffect(() => {
    if (input.current && !composition.current && !pending.current) updateInput(input.current, value);
  }, [value]);

  useEffect(() => () => {
    if (composition.current) window.focusSpaceDesktop?.setTaskComposition(false);
  }, []);

  function commit(element: HTMLInputElement) {
    const text = limitTask(element.value);
    updateInput(element, text);
    if (text === (pending.current?.text ?? getSnapshot().task)) return;

    const write = { text };
    pending.current = write;
    const settle = () => {
      if (pending.current !== write) return;
      pending.current = undefined;
      if (input.current === element && !composition.current) updateInput(element, getSnapshot().task);
    };
    void dispatch({ type: 'task', value: text }).then(settle, settle);
  }

  return <label className="task">
    <Icon name="task" />
    <input ref={input} aria-label={label} placeholder={label} defaultValue={initialValue.current}
      onCompositionStart={event => {
        const element = event.currentTarget;
        composition.current = { text: element.value, start: element.selectionStart, end: element.selectionEnd };
        window.focusSpaceDesktop?.setTaskComposition(true);
      }}
      onCompositionEnd={event => {
        const element = event.currentTarget;
        const marked = composition.current;
        const cancelled = event.data === '';
        // The final input event can arrive in the same event sequence as compositionend.
        queueMicrotask(() => {
          if (composition.current !== marked || input.current !== element) return;
          composition.current = undefined;
          window.focusSpaceDesktop?.setTaskComposition(false);
          if (marked && cancelled) {
            updateInput(element, marked.text);
            element.setSelectionRange(marked.start, marked.end);
          } else {
            commit(element);
          }
        });
      }}
      onInput={event => {
        if (!composition.current && !(event.nativeEvent as InputEvent).isComposing) commit(event.currentTarget);
      }}
      onBlur={() => { if (composition.current) window.focusSpaceDesktop?.setTaskComposition(false); }}
      onFocus={() => { if (composition.current) window.focusSpaceDesktop?.setTaskComposition(true); }}
      onKeyDown={event => {
        if (composition.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
          // Let the input method consume the key without running ancestor handlers.
          event.stopPropagation();
        }
      }} />
  </label>;
}
