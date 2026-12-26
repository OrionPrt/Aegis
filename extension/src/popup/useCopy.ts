import { useCallback, useEffect, useRef, useState } from "react";
import { reportError } from "../shared/errors";
import { copyField } from "../shared/messages";
import type { CopyableField } from "../shared/status";

const COPIED_FEEDBACK_MS = 2000;

interface CopiedField { loginId: string; field: CopyableField; }

export interface CopyFeedback {
    copied: CopiedField | null;
    copyError: string | null;
    copy: (loginId: string, field: CopyableField) => Promise<void>;
}

/** Copie avec retour visuel : `copied` désigne le dernier champ copié pendant 2 s. */
export function useCopy(): CopyFeedback {
    const [copied, setCopied] = useState<CopiedField | null>(null);
    const [copyError, setCopyError] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

    useEffect(() => () => clearTimeout(timer.current), []);

    const copy = useCallback(async (loginId: string, field: CopyableField) => {
        clearTimeout(timer.current);
        setCopied(null);
        setCopyError(null);
        try {
            await copyField(loginId, field);
        } catch (err) {
            setCopyError(reportError(err));
            return;
        }
        setCopied({ loginId, field });
        timer.current = setTimeout(() => setCopied(null), COPIED_FEEDBACK_MS);
    }, []);

    return { copied, copyError, copy };
}
