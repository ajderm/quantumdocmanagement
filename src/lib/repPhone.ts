/**
 * The rep's phone for quotes. Settings is the source. When a rep has none
 * there, the number they last typed on a quote is remembered on this computer
 * so it is filled in next time instead of being typed on every quote.
 */
const key = (portalId: string, email: string) => `qdm_rep_phone|${portalId}|${email.trim().toLowerCase()}`;

export function rememberedRepPhone(portalId?: string, email?: string): string {
  if (!portalId || !email) return "";
  try { return window.localStorage.getItem(key(portalId, email)) || ""; } catch { return ""; }
}

export function rememberRepPhone(portalId?: string, email?: string, phone?: string): void {
  if (!portalId || !email) return;
  try {
    const value = (phone || "").trim();
    // Ignore half-typed numbers.
    if (value.replace(/\D/g, "").length >= 10) window.localStorage.setItem(key(portalId, email), value);
  } catch { /* storage blocked */ }
}
