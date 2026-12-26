/**
 * Manifeste de l'extension, généré au build : l'adresse d'Aegis y figure deux
 * fois (permission d'hôte et CSP) et doit rester celle que le code appelle.
 */

export const PRODUCTION_ORIGIN = "https://www.aegis-protect.fr";

const ICON_SIZES = [16, 32, 48, 128] as const;

function icons(): Record<string, string> {
    return Object.fromEntries(ICON_SIZES.map((size) => [String(size), `icons/icon-${size}.png`]));
}

/** Origine seule (ni chemin, ni barre finale), en HTTPS hors machine locale. */
export function checkOrigin(origin: string): string {
    const url = new URL(origin);
    if (url.origin !== origin) throw new Error(`AEGIS_ORIGIN doit être une origine seule : ${origin}`);
    if (url.protocol !== "https:" && url.hostname !== "localhost") {
        throw new Error(`AEGIS_ORIGIN doit être en HTTPS : ${origin}`);
    }
    return origin;
}

export function buildManifest(origin: string, version: string): chrome.runtime.ManifestV3 {
    return {
        manifest_version: 3,
        name:             "Aegis",
        description:      "Retrouvez vos mots de passe Aegis dans le navigateur : cherchez, copiez, remplissez en un clic. Chiffrement de bout en bout.",
        version,
        // chrome.runtime.getContexts()
        minimum_chrome_version: "116",
        icons:      icons(),
        action:     { default_popup: "popup.html", default_title: "Aegis", default_icon: icons() },
        background: { service_worker: "service-worker.js", type: "module" },
        permissions:      ["storage", "offscreen", "idle", "clipboardWrite", "activeTab", "scripting"],
        host_permissions: [`${origin}/*`],
        content_security_policy: {
            extension_pages: [
                "default-src 'none'",
                "script-src 'self' 'wasm-unsafe-eval'", // Argon2id (hash-wasm)
                "style-src 'self'",
                "font-src 'self'",
                "img-src 'self'",
                `connect-src ${origin}`,
                "object-src 'none'",
                "base-uri 'none'",
                "form-action 'none'",
                "frame-ancestors 'none'",
            ].join("; "),
        },
    };
}
