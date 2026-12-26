import type { BrowserContext, CDPSession, Page } from "@playwright/test";

/**
 * Le popup tel que l'ouvre un clic sur l'icône. Seul ce clic donne accès à la
 * page (activeTab), et Playwright n'expose pas ce popup : on passe par CDP.
 */
export interface IconPopup {
    text: () => Promise<string>;
    /** Adresse de la page, telle que Chrome la donne à l'extension. */
    pageUrl: () => Promise<unknown>;
    /** Clique sur le bouton portant ce nom accessible, dès qu'il apparaît. */
    click: (name: string) => Promise<void>;
    isOpen: () => Promise<boolean>;
}

interface TargetInfo { targetId: string; type: string; url: string; embedderData?: { tabActive?: boolean }; }
interface EvaluateReply { id?: number; result?: { result?: { value?: unknown }; exceptionDetails?: { text: string } }; }

async function listTargets(cdp: CDPSession, type: string): Promise<TargetInfo[]> {
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type }] });
    return targetInfos as TargetInfo[];
}

async function waitFor<T>(read: () => Promise<T | undefined>, what: string): Promise<T> {
    for (let attempt = 0; attempt < 50; attempt++) {
        const value = await read();
        if (value !== undefined) return value;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Introuvable : ${what}`);
}

export async function clickExtensionIcon(context: BrowserContext, page: Page, popupUrl: string): Promise<IconPopup> {
    const browser = context.browser();
    if (!browser) throw new Error("Navigateur inaccessible par CDP.");
    await page.bringToFront();
    const cdp = await browser.newBrowserCDPSession();
    const tab = await waitFor(
        async () => (await listTargets(cdp, "tab")).find((t) => t.embedderData?.tabActive && t.url === page.url()), "onglet actif");
    // Un popup ouvert dans un onglet a la même adresse : on l'écarte.
    const before = new Set((await listTargets(cdp, "page")).map((t) => t.targetId));
    const findPopup = async () => (await listTargets(cdp, "page")).find((t) => t.url === popupUrl && !before.has(t.targetId));
    // Absente des types de Playwright : commande CDP expérimentale.
    await (cdp.send as unknown as (method: string, params: object) => Promise<void>).call(
        cdp, "Extensions.triggerAction", { id: new URL(popupUrl).host, targetId: tab.targetId });
    const { targetId } = await waitFor(findPopup, "popup de l'icône");
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: false });

    let lastId = 0;
    async function evaluate(expression: string): Promise<unknown> {
        const id = ++lastId;
        const reply = new Promise<EvaluateReply>((resolve) => {
            cdp.on("Target.receivedMessageFromTarget", ({ message }) => {
                const parsed = JSON.parse(message) as EvaluateReply;
                if (parsed.id === id) resolve(parsed);
            });
        });
        await cdp.send("Target.sendMessageToTarget", {
            sessionId, message: JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true } }),
        });
        const { result } = await reply;
        if (result?.exceptionDetails) throw new Error(result.exceptionDetails.text);
        return result?.result?.value;
    }

    return {
        text:   async () => String(await evaluate("document.body.innerText")),
        pageUrl: () => evaluate("chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => tab.url)"),
        isOpen: async () => (await listTargets(cdp, "page")).some((t) => t.targetId === targetId),
        click:  async (name) => {
            const button = `document.querySelector(${JSON.stringify(`button[aria-label=${JSON.stringify(name)}]`)})`;
            await waitFor(async () => (await evaluate(`${button} !== null`)) ? true : undefined, name);
            // Différé : remplir ferme le popup, qui ne répondrait plus.
            await evaluate(`setTimeout(() => ${button}.click()), undefined`);
        },
    };
}
