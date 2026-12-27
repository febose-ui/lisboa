export function keyboardFocus() {
  const target = document.activeElement;
  return target instanceof HTMLElement && target.matches(":focus-visible") ? target : null;
}

export function cycleFocus(panel: HTMLElement, event: KeyboardEvent) {
  event.preventDefault();
  const items = [
    ...panel.querySelectorAll<HTMLElement>("button, input, select, a[href], [tabindex]"),
  ].filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length);
  const index = items.indexOf(document.activeElement as HTMLElement);
  const next =
    index < 0
      ? event.shiftKey
        ? items.length - 1
        : 0
      : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
  (items[next] ?? panel).focus();
}
