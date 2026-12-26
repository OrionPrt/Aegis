import { useMemo, useState } from "react";
import { splitByPage } from "../shared/site-match";
import type { LoginSummary } from "../shared/status";
import { LoginRow } from "./LoginRow";
import { searchLogins } from "./search";
import { useActivePage } from "./useActivePage";
import { useLoginActions } from "./useLoginActions";

interface LoginListProps {
    logins: LoginSummary[];
    /** Échec de la dernière synchronisation : la liste date de la précédente. */
    error: string | null;
}

export function LoginList({ logins, error }: LoginListProps) {
    const [search, setSearch] = useState("");
    const { copied, actionError, copy, fill } = useLoginActions();
    const page = useActivePage();
    const found = useMemo(() => searchLogins(logins, search), [logins, search]);
    const { matching, others } = useMemo(() => splitByPage(found, page?.url ?? null), [found, page]);
    const message = actionError ?? error;

    const renderRow = (login: LoginSummary, onFill?: () => void) => (
        <LoginRow
            key={login.id} login={login} onCopy={(id, field) => void copy(id, field)} onFill={onFill}
            copied={copied?.loginId === login.id ? copied.field : null}
        />
    );

    return (
        <>
            <input
                type="search" className="search" value={search} autoFocus autoComplete="off" spellCheck={false}
                placeholder="Rechercher" aria-label="Rechercher une connexion"
                onChange={(e) => setSearch(e.target.value)}
            />
            {message && <p className="error" role="alert">{message}</p>}
            <p className="sr-only" role="status">{copied ? "Copié. Le presse-papiers sera vidé dans 30 secondes." : ""}</p>
            {found.length === 0 && (
                <p className="empty">{logins.length === 0 ? "Aucune connexion dans votre coffre." : "Aucun résultat."}</p>
            )}
            <div className="logins">
                {page && matching.length > 0 && (
                    <section aria-labelledby="matching-title">
                        <h2 id="matching-title">Pour {new URL(page.url).hostname}</h2>
                        <ul>{matching.map((login) => renderRow(login, () => void fill(login.id, page.tabId)))}</ul>
                    </section>
                )}
                {others.length > 0 && (
                    <section aria-label="Autres connexions">
                        {matching.length > 0 && <h2 aria-hidden>Autres connexions</h2>}
                        <ul>{others.map((login) => renderRow(login))}</ul>
                    </section>
                )}
            </div>
        </>
    );
}
