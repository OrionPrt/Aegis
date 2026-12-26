import { UserFacingError } from "../shared/errors";
import { readCredentials } from "../shared/messages";
import type { Credentials } from "../shared/status";
import { fillLoginForm } from "./fill-form";

interface OpenPage { url: string; documentId: string; }

/** Lue dans la page elle-même : adresse et document vont forcément ensemble. */
async function readPage(tabId: number): Promise<OpenPage> {
    try {
        const [injection] = await chrome.scripting.executeScript({
            target: { tabId, frameIds: [0] },
            func:   () => ({ url: location.href, origin: self.origin }),
        });
        if (!injection?.result) throw new Error("Adresse de la page illisible.");
        const { url, origin } = injection.result;
        // Page que le site isole de lui-même (CSP sandbox), souvent un contenu
        // déposé par quelqu'un d'autre : son adresse ne prouve rien.
        if (origin === "null") throw new Error("Page isolée de son site.");
        return { url, documentId: injection.documentId };
    } catch (cause) {
        throw new UserFacingError("Cette page ne peut pas être remplie.", { cause });
    }
}

async function fillDocument(tabId: number, documentId: string, credentials: Credentials): Promise<boolean> {
    try {
        const [injection] = await chrome.scripting.executeScript({
            // Ce document et aucun autre : si l'onglet a changé de page depuis
            // la vérification de l'adresse, Chrome refuse.
            target: { tabId, documentIds: [documentId] },
            func:   fillLoginForm,
            args:   [credentials],
        });
        return injection?.result === true;
    } catch (cause) {
        throw new UserFacingError("La page a changé entre-temps. Réessayez.", { cause });
    }
}

/**
 * Remplit la page principale de l'onglet, jamais ses iframes. Le coffre ne
 * donne l'identifiant et le mot de passe que si l'adresse lui correspond.
 */
export async function fillPage(tabId: number, loginId: string): Promise<void> {
    const { url, documentId } = await readPage(tabId);
    const credentials = await readCredentials(loginId, url);
    if (await fillDocument(tabId, documentId, credentials)) return;
    throw new UserFacingError("Aucun champ de connexion trouvé sur cette page. Utilisez plutôt la copie.");
}
