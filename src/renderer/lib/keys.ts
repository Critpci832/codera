/** Ctrl+Shift+Enter (Cmd+Shift+Enter on a Mac), including the number-pad Enter key. */
export function isCheckShortcut(ev: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'key' | 'code'>) {
  return (ev.ctrlKey || ev.metaKey) && ev.shiftKey && !ev.altKey && (ev.key === 'Enter' || ev.code === 'Enter' || ev.code === 'NumpadEnter');
}
