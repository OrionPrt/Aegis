/**
 * Quelles connexions proposer sur une page. Règle : même domaine enregistrable
 * (accounts.google.com et mail.google.com), d'après la Public Suffix List. Sa
 * partie privée compte aussi : alice.github.io et bob.github.io sont deux sites.
 */

import { parse } from "tldts";
import { normalizeEntryUrl, safeHttpUrl } from "../../../frontend/src/lib/url";
import type { LoginSummary } from "./status";

/** « exact » : même hôte. « domain » : autre hôte du même domaine. */
export type SiteMatch = "exact" | "domain";

/** null pour une IP, localhost ou un suffixe absent de la liste (réseau local). */
function registrableDomain(hostname: string): string | null {
    const { domain, isIcann, isPrivate } = parse(hostname, { allowPrivateDomains: true });
    return isIcann || isPrivate ? domain : null;
}

export function matchSite(entryUrl: string, pageUrl: string): SiteMatch | null {
    const entryHref = normalizeEntryUrl(entryUrl).url;
    const pageHref = safeHttpUrl(pageUrl);
    if (!entryHref || !pageHref) return null;
    const entry = new URL(entryHref);
    const page = new URL(pageHref);

    // En HTTP, n'importe qui sur le réseau peut se faire passer pour le site.
    if (page.protocol === "http:" && entry.protocol === "https:") return null;

    const domain = registrableDomain(page.hostname);
    // Sans domaine, le port distingue les applications (localhost, NAS).
    if (domain === null) return page.host === entry.host ? "exact" : null;
    if (page.hostname === entry.hostname) return "exact";
    return domain === registrableDomain(entry.hostname) ? "domain" : null;
}

export interface LoginsForPage {
    /** Même hôte d'abord, puis le reste du domaine. */
    matching: LoginSummary[];
    others: LoginSummary[];
}

export function splitByPage(logins: LoginSummary[], pageUrl: string | null): LoginsForPage {
    if (pageUrl === null) return { matching: [], others: logins };
    const rated = logins.map((login) => ({ login, match: matchSite(login.url, pageUrl) }));
    const withMatch = (wanted: SiteMatch | null) =>
        rated.filter(({ match }) => match === wanted).map(({ login }) => login);
    return { matching: [...withMatch("exact"), ...withMatch("domain")], others: withMatch(null) };
}
