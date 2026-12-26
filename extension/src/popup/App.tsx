import { Lock } from "lucide-react";
import { LoginList } from "./LoginList";
import { UnlockForm } from "./UnlockForm";
import { useVault } from "./useVault";

export function App() {
    const { status, rememberedEmail, error, unlock, lock } = useVault();

    return (
        <main>
            <header>
                <img src="/icons/icon-48.png" alt="" width={24} height={24} />
                <span>Aegis</span>
                {status?.state === "unlocked" && (
                    <button type="button" className="icon-btn lock" title={`Verrouiller (${status.email})`}
                        aria-label="Verrouiller" onClick={() => void lock()}>
                        <Lock size={16} aria-hidden />
                    </button>
                )}
            </header>
            {status === null && error && <p className="error" role="alert">{error}</p>}
            {status?.state === "unlocked" && <LoginList logins={status.logins} error={error} />}
            {(status?.state === "locked" || status?.state === "unlocking") && (
                <UnlockForm
                    initialEmail={rememberedEmail} busy={status.state === "unlocking"}
                    error={error} onUnlock={unlock}
                />
            )}
            <footer>
                <a href={__AEGIS_ORIGIN__} target="_blank" rel="noreferrer">Ouvrir Aegis</a>
                <a href={`${__AEGIS_ORIGIN__}/privacy`} target="_blank" rel="noreferrer">Confidentialité</a>
            </footer>
        </main>
    );
}
