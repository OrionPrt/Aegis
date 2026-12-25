import type { RememberedAccount } from "../shared/status";

const ACCOUNT_KEY = "account";

function isAccount(value: unknown): value is RememberedAccount {
    if (typeof value !== "object" || value === null) return false;
    const { email, sessionId } = value as Partial<RememberedAccount>;
    return typeof email === "string" && (sessionId === null || typeof sessionId === "string");
}

export async function loadAccount(): Promise<RememberedAccount | null> {
    const { [ACCOUNT_KEY]: account } = await chrome.storage.local.get(ACCOUNT_KEY);
    return isAccount(account) ? account : null;
}

export async function saveAccount({ email, sessionId }: RememberedAccount): Promise<void> {
    await chrome.storage.local.set({ [ACCOUNT_KEY]: { email, sessionId } });
}

/** Garde l'email ; ne touche pas à une session plus récente. */
export async function forgetSession(sessionId: string): Promise<void> {
    const account = await loadAccount();
    if (account?.sessionId === sessionId) await saveAccount({ ...account, sessionId: null });
}
