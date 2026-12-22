/** HubSpot holds "+18066320332", "806-741-1080", ...; documents print "(806) 632-0332". */
export function formatPhone(value?: string | null): string {
  const raw = (value ?? "").trim();
  const m = /^[\d\s().+-]+$/.test(raw) ? raw.replace(/\D/g, "").match(/^1?(\d{3})(\d{3})(\d{4})$/) : null;
  // Anything else (extensions, other countries, already formatted) is kept.
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : raw;
}
