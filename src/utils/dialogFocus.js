// Scope keyboard navigation to the topmost product dialog.
export function trapDialogFocus(dialog) {
  const doc = dialog.ownerDocument;
  const controls = () => Array.from(dialog.querySelectorAll(
    'button:not(:disabled), a[href], [tabindex="0"]:not(:disabled)'
  )).filter(el => el.tabIndex >= 0 && !el.closest('[hidden], [inert]') &&
    el.checkVisibility?.({ visibilityProperty: true }) !== false);
  const focusFirst = () => (controls()[0] || dialog).focus({ preventScroll: true });
  const redirect = event => {
    if (!dialog.contains(event.target)) focusFirst();
  };
  const onTab = event => {
    if (event.key !== 'Tab') return;
    const items = controls();
    const index = items.indexOf(doc.activeElement);
    if (index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
      event.preventDefault();
      (items[event.shiftKey ? items.length - 1 : 0] || dialog).focus();
    }
  };
  focusFirst();
  doc.addEventListener('focusin', redirect);
  doc.addEventListener('keydown', onTab);
  return () => {
    doc.removeEventListener('focusin', redirect);
    doc.removeEventListener('keydown', onTab);
  };
}
