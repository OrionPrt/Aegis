import { useEffect, useState } from "react";
import { reportError } from "../shared/errors";

export interface ActivePage { tabId: number; url: string; }

/**
 * Page sur laquelle l'extension a été ouverte. Chrome n'en donne l'adresse que
 * parce que l'utilisateur a cliqué sur l'icône (activeTab) ; null sinon.
 */
export function useActivePage(): ActivePage | null {
    const [page, setPage] = useState<ActivePage | null>(null);

    useEffect(() => {
        chrome.tabs.query({ active: true, currentWindow: true }).then(
            ([tab]) => { if (tab?.id !== undefined && tab.url) setPage({ tabId: tab.id, url: tab.url }); },
            // Sans adresse, la liste reste utilisable : seul le remplissage manque.
            (err: unknown) => { reportError(err); },
        );
    }, []);

    return page;
}
