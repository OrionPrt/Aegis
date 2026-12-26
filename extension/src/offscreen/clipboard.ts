/**
 * Presse-papiers depuis le document offscreen : l'effacement a lieu même si le
 * popup s'est fermé. navigator.clipboard exige le focus, qu'une page masquée
 * n'a jamais ; execCommand s'en passe avec la permission clipboardWrite.
 */

import { CLIPBOARD_CLEAR_MS } from "../../../frontend/src/lib/clipboard";
import { UserFacingError } from "../shared/errors";

function writeClipboard(value: string): boolean {
    let written = false;
    function onCopy(event: ClipboardEvent) {
        if (!event.clipboardData) return;
        event.clipboardData.setData("text/plain", value);
        event.preventDefault();
        written = true;
    }
    document.addEventListener("copy", onCopy);
    try {
        return document.execCommand("copy") && written;
    } finally {
        document.removeEventListener("copy", onCopy);
    }
}

let clearTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Copie `value`, puis vide le presse-papiers après 30 s. À l'aveugle, comme
 * sur le site : vérifier que la valeur est encore la nôtre demanderait la
 * permission de lire tout ce que l'utilisateur copie.
 */
export function copySecret(value: string): void {
    if (!writeClipboard(value)) throw new UserFacingError("Copie impossible : Chrome a refusé l'accès au presse-papiers.");
    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = setTimeout(() => {
        clearTimer = null;
        if (!writeClipboard("")) console.warn("[aegis] Presse-papiers non vidé.");
    }, CLIPBOARD_CLEAR_MS);
}
