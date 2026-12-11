// REQ-4.3.2 / WCAG 2.4.3 when the control that had keyboard focus disappears (a form is closed, a card is dealt
// with), focus has to be put somewhere sensible, or the keyboard user is left to start again from the top.

// For an element that replaces what was just used, such as a success message. Needs tabIndex={-1} unless the
// element can take focus anyway. Declared once, so React calls it only when the element appears.
export const focusOnMount = (element: HTMLElement | null) => element?.focus();
