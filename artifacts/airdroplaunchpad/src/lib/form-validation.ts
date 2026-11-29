export function focusFormError(form: HTMLFormElement, selector: string, message: string): void {
  const field = form.querySelector<HTMLElement>(selector);
  if (!field) return;
  if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) {
    field.setCustomValidity(message);
    field.focus();
    const clear = () => field.setCustomValidity('');
    field.addEventListener('input', clear, { once: true });
    field.addEventListener('change', clear, { once: true });
    field.reportValidity();
    return;
  }
  field.focus();
}
