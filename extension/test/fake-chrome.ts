import { vi } from "vitest";

export const EXTENSION_ID = "aegisextension";
export const EXTENSION_URL = `chrome-extension://${EXTENSION_ID}/`;

type Sender = chrome.runtime.MessageSender;
type Listener = (message: unknown, sender: Sender, sendResponse: (reply: unknown) => void) => boolean;

export interface Injection {
    target: { tabId: number; frameIds?: number[]; documentIds?: string[] };
    func: (...args: never[]) => unknown;
    args?: unknown[];
}

/** Ce que l'extension utilise de l'API chrome, avec de vrais échanges de messages. */
export function installFakeChrome() {
    const listeners = new Set<Listener>();
    const idleListeners = new Set<(state: string) => void>();
    const stored: Record<string, unknown> = {};
    let offscreenDocuments = 0;

    function deliver(message: unknown, sender: Sender): Promise<unknown> {
        return new Promise((resolve, reject) => {
            const answered = [...listeners].map((listener) => listener(message, sender, resolve));
            if (!answered.includes(true)) reject(new Error("Receiving end does not exist."));
        });
    }

    const createDocument = vi.fn(async () => {
        await Promise.resolve();
        if (offscreenDocuments > 0) throw new Error("Only a single offscreen document may be created.");
        offscreenDocuments += 1;
    });

    /** Onglet actif ; sans adresse tant que activeTab n'est pas accordée. */
    const activeTab: { id: number; url?: string } = { id: 7 };
    const executeScript = vi.fn<(injection: Injection) => Promise<{ result: unknown; documentId: string }[]>>(
        async () => { throw new Error("Cannot access contents of the page."); });

    vi.stubGlobal("chrome", {
        tabs:      { query: async () => [{ ...activeTab }] },
        scripting: { executeScript },
        runtime: {
            id:          EXTENSION_ID,
            getURL:      (path: string) => EXTENSION_URL + path,
            onMessage:   { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
            sendMessage: (message: unknown) =>
                deliver(structuredClone(message), { id: EXTENSION_ID, url: `${EXTENSION_URL}popup.html` }),
            getContexts: async () => Array.from({ length: offscreenDocuments }, () => ({})),
            ContextType: { OFFSCREEN_DOCUMENT: "OFFSCREEN_DOCUMENT" },
        },
        offscreen: { createDocument, Reason: { CLIPBOARD: "CLIPBOARD" } },
        storage: { local: {
            get: async (key: string) => (key in stored ? { [key]: stored[key] } : {}),
            set: async (items: Record<string, unknown>) => { Object.assign(stored, items); },
        } },
        idle: { onStateChanged: { addListener: (l: (state: string) => void) => idleListeners.add(l) } },
    });

    return {
        stored,
        activeTab,
        executeScript,
        createDocument,
        deliver,
        emitIdleState: (state: string) => { for (const listener of idleListeners) listener(state); },
    };
}
