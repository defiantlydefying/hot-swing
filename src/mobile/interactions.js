// A short release response for real controls, including keyboard clicks.
// No React state changes: pressing a control never rerenders the analyzer.
const running = new Set()
const presses = new WeakMap()

export function feedbackControl(origin) {
  if (!(origin instanceof Element) || origin.matches('input, select, textarea')) return
  const control = origin.closest('button, a[href], summary, .file, .dropzone')
  if (!control || control.closest(':disabled, [aria-disabled="true"], [data-no-feedback]')) return
  return control
}

export function cancelPressFeedback() {
  for (const animation of running) animation.cancel()
  running.clear()
}

export function pressFeedback(event) {
  const control = feedbackControl(event.target)
  if (!control || control.closest('[data-animations="off"]')) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !control.animate) return
  // Range/chart controls must stay precisely under the pointer.
  if (control.matches('.swing-bar, .hol-dot, .settings-switch')) return
  // Tabs keep their hit area still; only their symbol settles on release.
  const target = control.matches('.tab') ? control.querySelector('.icon') : control
  if (!target) return
  const subtle = control.matches('.card, .dropzone, .podium-spot')
  presses.get(target)?.cancel()
  const animation = target.animate([
    { transform: `scale(${subtle ? 0.99 : 0.965})`, offset: 0, easing: 'cubic-bezier(.16,1,.3,1)' },
    { transform: `scale(${subtle ? 1.004 : 1.025})`, offset: 0.48, easing: 'ease-in-out' },
    { transform: `scale(${subtle ? 0.999 : 0.996})`, offset: 0.76, easing: 'ease-out' },
    { transform: 'scale(1)' },
  ], { duration: 460, easing: 'linear' })
  presses.set(target, animation)
  running.add(animation)
  const cleanup = () => {
    running.delete(animation)
    if (presses.get(target) === animation) presses.delete(target)
  }
  animation.onfinish = cleanup
  animation.oncancel = cleanup
}
