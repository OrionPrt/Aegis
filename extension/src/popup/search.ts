import type { LoginSummary } from "../shared/status";

/** Même recherche que sur le site : nom, identifiant, adresse et tags. */
export function searchLogins(logins: LoginSummary[], search: string): LoginSummary[] {
    const query = search.trim().toLowerCase();
    if (!query) return logins;
    return logins.filter(({ label, username, url, tags }) =>
        [label, username, url, ...tags].some((text) => text.toLowerCase().includes(query)));
}
