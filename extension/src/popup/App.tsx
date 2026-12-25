import { UnlockForm } from "./UnlockForm";
import { useVault } from "./useVault";

interface UnlockedProps {
    email: string;
    entryCount: number;
    onLock: () => Promise<void>;
}

function Unlocked({ email, entryCount, onLock }: UnlockedProps) {
    const count = entryCount === 0 ? "Aucun élément" : `${entryCount} élément${entryCount > 1 ? "s" : ""}`;
    return (
        <section className="unlocked">
            <h1>Coffre déverrouillé</h1>
            <p className="email" title={email}>{email}</p>
            <p>{count}</p>
            <button type="button" className="secondary" onClick={() => void onLock()}>Verrouiller</button>
        </section>
    );
}

export function App() {
    const { status, rememberedEmail, error, unlock, lock } = useVault();

    return (
        <main>
            <header>
                <img src="/icons/icon-48.png" alt="" width={24} height={24} />
                <span>Aegis</span>
            </header>
            {status === null && error && <p className="error" role="alert">{error}</p>}
            {status?.state === "unlocked" && (
                <Unlocked email={status.email} entryCount={status.entryCount} onLock={lock} />
            )}
            {(status?.state === "locked" || status?.state === "unlocking") && (
                <UnlockForm
                    initialEmail={rememberedEmail} busy={status.state === "unlocking"}
                    error={error} onUnlock={unlock}
                />
            )}
            <footer>
                <a href={__AEGIS_ORIGIN__} target="_blank" rel="noreferrer">Ouvrir Aegis</a>
            </footer>
        </main>
    );
}
