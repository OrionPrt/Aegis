/**
 * Service worker : Chrome l'arrête et le relance à volonté, il ne garde donc
 * aucun état. Il fait ce que le document offscreen ne peut pas (stockage,
 * création du document, verrouillage de l'ordinateur).
 */

import { askVault, listen } from "../shared/messages";
import { forgetSession, loadAccount, saveAccount } from "./account-store";
import { ensureOffscreen, hasOffscreen } from "./offscreen-document";

listen("background", (request) => {
    switch (request.type) {
        case "ensure-offscreen": return ensureOffscreen();
        case "load-account":     return loadAccount();
        case "save-account":     return saveAccount(request.account);
        case "forget-session":   return forgetSession(request.sessionId);
    }
});

async function lockVault(): Promise<void> {
    if (await hasOffscreen()) await askVault({ type: "lock" });
}

chrome.idle.onStateChanged.addListener((state) => {
    if (state !== "locked") return;
    lockVault().catch((err: unknown) => console.error("[aegis] Verrouillage impossible.", err));
});
