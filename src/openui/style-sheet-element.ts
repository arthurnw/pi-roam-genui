// CSP-safe style container for OpenUI's runtime CSS.
// Pi Roam's CSP (`style-src 'self'`) blocks runtime `<style>` tags; our build script rewrites
// OpenUI's `createElement("style")` calls to `createElement("anw-genui-style")`, which syncs
// its text content into a constructable CSSStyleSheet attached to `document.adoptedStyleSheets`.

const TAG_NAME = "anw-genui-style";

class AnwGenuiStyleElement extends HTMLElement {
	readonly #sheet = new CSSStyleSheet();
	readonly #observer = new MutationObserver(() => this.#sync());

	connectedCallback(): void {
		this.#sync();
		if (!document.adoptedStyleSheets.includes(this.#sheet)) {
			document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.#sheet];
		}
		this.#observer.observe(this, { characterData: true, childList: true, subtree: true });
	}

	disconnectedCallback(): void {
		this.#observer.disconnect();
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== this.#sheet);
	}

	#sync(): void {
		try {
			this.#sheet.replaceSync(this.textContent ?? "");
		} catch {
			// Ignore transient partial CSS writes.
		}
	}
}

if (typeof customElements !== "undefined" && customElements.get(TAG_NAME) === undefined) {
	customElements.define(TAG_NAME, AnwGenuiStyleElement);
}
