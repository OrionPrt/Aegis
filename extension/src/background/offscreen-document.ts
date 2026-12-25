const OFFSCREEN_PATH = "offscreen.html";

export async function hasOffscreen(): Promise<boolean> {
    const contexts = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    return contexts.length > 0;
}

let creating: Promise<void> | null = null;

async function createIfMissing(): Promise<void> {
    if (await hasOffscreen()) return;
    await chrome.offscreen.createDocument({
        url:           OFFSCREEN_PATH,
        reasons:       [chrome.offscreen.Reason.CLIPBOARD],
        justification: "Garder le coffre déverrouillé en mémoire et vider le presse-papiers après une copie.",
    });
}

/** Chrome n'accepte qu'un document offscreen : une seule création à la fois. */
export function ensureOffscreen(): Promise<void> {
    creating ??= createIfMissing().finally(() => { creating = null; });
    return creating;
}
