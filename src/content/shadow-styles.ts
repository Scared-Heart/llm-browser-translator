/**
 * Attaches CSS text to a ShadowRoot using constructable `adoptedStyleSheets`
 * when supported (avoids inline `<style>` CSP restrictions), with a graceful
 * `<style>` element fallback for environments without constructable stylesheets.
 */
export function attachShadowStyles(shadow: ShadowRoot, cssText: string): void {
  const doc = shadow.ownerDocument;
  const win = doc.defaultView;

  try {
    const SheetCtor =
      win?.CSSStyleSheet ??
      (typeof CSSStyleSheet !== 'undefined' ? CSSStyleSheet : undefined);

    if (
      SheetCtor &&
      'adoptedStyleSheets' in shadow &&
      typeof SheetCtor.prototype.replaceSync === 'function'
    ) {
      const sheet = new SheetCtor();
      sheet.replaceSync(cssText);
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
      return;
    }
  } catch {
    // Fall back to <style> injection below
  }

  const style = doc.createElement('style');
  style.textContent = cssText;
  shadow.appendChild(style);
}
