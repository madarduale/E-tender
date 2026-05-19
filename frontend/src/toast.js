export function notify(message, tone = 'success') {
  if (!message) {
    return;
  }
  window.dispatchEvent(new CustomEvent('app:toast', {
    detail: {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      message,
      tone,
    },
  }));
}
