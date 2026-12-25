import { useCallback, useEffect, useRef, useState } from "react";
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

    // Une synchronisation lente peut finir après un verrouillage : seul le
    // résultat de la dernière action s'affiche.
    const lastRun = useRef(0);
    const run = useCallback(async (action: () => Promise<VaultStatus>) => {
        const id = ++lastRun.current;
        setError(null);
        try {
            const next = await action();
            if (id === lastRun.current) setStatus(next);
        } catch (err) {
            const message = reportError(err);
            if (id === lastRun.current) setError(message);
        }
    }, []);

    useEffect(() => {
        // Avant la première lecture, pour ne manquer aucun changement.
        const stop = listen("popup", ({ status: next }) => {
            setStatus(next);
            // Une erreur de la liste n'a plus de sens une fois verrouillé. Celle
            // qui explique un verrouillage arrive après ce message.
            if (next.state === "locked") setError(null);
        });
        readInitialState().then(
            (initial) => {
                setRememberedEmail(initial.email);
                setStatus(initial.status);
                // Affiche aussitôt le coffre déjà lu, puis ce qui a changé ailleurs.
                if (initial.status.state === "unlocked") void run(() => askVault({ type: "sync" }));
            },
            (err: unknown) => setError(reportError(err)),
        );
        return stop;
    }, [run]);

    const unlock = useCallback(
        (email: string, password: string) => run(() => askVault({ type: "unlock", email, password })), [run]);
    const lock = useCallback(() => run(() => askVault({ type: "lock" })), [run]);

    return { status, rememberedEmail, error, unlock, lock };
}
