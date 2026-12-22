/**
 * A date picked on a calendar, stored so it stays that date.
 *
 * Pickers return midnight on the computer in use. Saved as a moment in time,
 * January 1 picked in Belgrade reads back as December 31 in Lubbock. Noon UTC
 * falls on the same calendar day everywhere either office works.
 */
export function calendarDate(picked?: Date | null): Date | null {
  if (!picked) return null;
  return new Date(Date.UTC(picked.getFullYear(), picked.getMonth(), picked.getDate(), 12));
}
