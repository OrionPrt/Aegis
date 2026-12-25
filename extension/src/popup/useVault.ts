import { useCallback, useEffect, useState } from "react";
import { reportError } from "../shared/errors";
import { askVault, ensureOffscreen, listen, loadAccount } from "../shared/messages";
import type { VaultStatus } from "../shared/status";

export interface VaultView {
    /** null : état pas encore lu. */
    status: VaultStatus | null;
    /** Email de la dernière connexion, pour préremplir le formulaire. */
    rememberedEmail: string;
    error: string | null;
    unlock: (email: string, password: string) => Promise<void>;
    lock: () => Promise<void>;
}

async function readInitialState(): Promise<{ email: string; status: VaultStatus }> {
    await ensureOffscreen();
    const account = await loadAccount();
    return { email: account?.email ?? "", status: await askVault({ type: "status" }) };
}

export function useVault(): VaultView {
    const [status, setStatus] = useState<VaultStatus | null>(null);
    const [rememberedEmail, setRememberedEmail] = useState("");
    const [error, setError] = useState<string | null>(null);

    const run = useCallback(async (action: () => Promise<VaultStatus>) => {
        setError(null);
        try {
            setStatus(await action());
        } catch (err) {
            setError(reportError(err));
        }
    }, []);

    useEffect(() => {
        // Avant la première lecture, pour ne manquer aucun changement.
        const stop = listen("popup", (event) => { setStatus(event.status); });
        readInitialState().then(
            (initial) => {
                setRememberedEmail(initial.email);
                setStatus(initial.status);
            },
            (err: unknown) => setError(reportError(err)),
        );
        return stop;
    }, []);

    const unlock = useCallback(
        (email: string, password: string) => run(() => askVault({ type: "unlock", email, password })), [run]);
    const lock = useCallback(() => run(() => askVault({ type: "lock" })), [run]);

    return { status, rememberedEmail, error, unlock, lock };
}
