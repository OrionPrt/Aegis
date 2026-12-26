import { useCallback, useEffect, useRef, useState } from "react";
import { reportError } from "../shared/errors";
import { copyField, fillTab } from "../shared/messages";
import type { CopyableField } from "../shared/status";

const COPIED_FEEDBACK_MS = 2000;

interface CopiedField { loginId: string; field: CopyableField; }

export interface LoginActions {
    /** Dernier champ copié, pendant 2 s. */
    copied: CopiedField | null;
    /** Échec de la dernière action. */
    actionError: string | null;
    copy: (loginId: string, field: CopyableField) => Promise<void>;
    /** Remplit la page de l'onglet, puis ferme le popup pour la laisser voir. */
    fill: (loginId: string, tabId: number) => Promise<void>;
}

export function useLoginActions(): LoginActions {
    const [copied, setCopied] = useState<CopiedField | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

    useEffect(() => () => clearTimeout(timer.current), []);

    const run = useCallback(async (action: () => Promise<void>, onDone: () => void) => {
        clearTimeout(timer.current);
        setCopied(null);
        setActionError(null);
        try {
            await action();
        } catch (err) {
            setActionError(reportError(err));
            return;
        }
        onDone();
    }, []);

    const copy = useCallback((loginId: string, field: CopyableField) => run(
        () => copyField(loginId, field),
        () => {
            setCopied({ loginId, field });
            timer.current = setTimeout(() => setCopied(null), COPIED_FEEDBACK_MS);
        },
    ), [run]);

    const fill = useCallback(
        (loginId: string, tabId: number) => run(() => fillTab(tabId, loginId), () => window.close()), [run]);

    return { copied, actionError, copy, fill };
}
