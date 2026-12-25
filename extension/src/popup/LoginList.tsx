import { useMemo, useState } from "react";
import type { LoginSummary } from "../shared/status";
import { LoginRow } from "./LoginRow";
import { searchLogins } from "./search";
import { useCopy } from "./useCopy";

interface LoginListProps {
    logins: LoginSummary[];
    /** Échec de la dernière synchronisation : la liste date de la précédente. */
    error: string | null;
}

export function LoginList({ logins, error }: LoginListProps) {
    const [search, setSearch] = useState("");
    const { copied, copyError, copy } = useCopy();
    const found = useMemo(() => searchLogins(logins, search), [logins, search]);
    const message = copyError ?? error;

    return (
        <>
            <input
                type="search" className="search" value={search} autoFocus autoComplete="off" spellCheck={false}
                placeholder="Rechercher" aria-label="Rechercher une connexion"
                onChange={(e) => setSearch(e.target.value)}
            />
            {message && <p className="error" role="alert">{message}</p>}
            <p className="sr-only" role="status">{copied ? "Copié. Le presse-papiers sera vidé dans 30 secondes." : ""}</p>
            {found.length === 0 ? (
                <p className="empty">{logins.length === 0 ? "Aucune connexion dans votre coffre." : "Aucun résultat."}</p>
            ) : (
                <ul className="logins">
                    {found.map((login) => (
                        <LoginRow
                            key={login.id} login={login} onCopy={(id, field) => void copy(id, field)}
                            copied={copied?.loginId === login.id ? copied.field : null}
                        />
                    ))}
                </ul>
            )}
        </>
    );
}
