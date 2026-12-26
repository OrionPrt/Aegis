import { useState, type FormEvent } from "react";

interface UnlockFormProps {
    initialEmail: string;
    busy: boolean;
    error: string | null;
    onUnlock: (email: string, password: string) => Promise<void>;
}

export function UnlockForm({ initialEmail, busy, error, onUnlock }: UnlockFormProps) {
    const [email, setEmail] = useState(initialEmail);
    const [password, setPassword] = useState("");
    const [validationError, setValidationError] = useState<string | null>(null);

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        if (busy) return;
        if (!email.trim() || !password) {
            setValidationError("Saisissez votre email et votre mot de passe maître.");
            return;
        }
        setValidationError(null);
        setPassword("");
        void onUnlock(email, password);
    }

    const message = validationError ?? error;

    return (
        <form className="unlock" onSubmit={handleSubmit} noValidate>
            <label htmlFor="email">Email</label>
            <input
                id="email" type="email" value={email} disabled={busy} autoFocus={!initialEmail}
                autoComplete="off" spellCheck={false} placeholder="vous@exemple.com"
                onChange={(e) => setEmail(e.target.value)}
            />
            <label htmlFor="password">Mot de passe maître</label>
            <input
                id="password" type="password" value={password} disabled={busy} autoFocus={!!initialEmail}
                autoComplete="off" onChange={(e) => setPassword(e.target.value)}
            />
            {message && !busy && <p className="error" role="alert">{message}</p>}
            <button className="primary" type="submit" disabled={busy}>
                {busy ? <><span className="spinner" aria-hidden="true" /> Déverrouillage…</> : "Déverrouiller"}
            </button>
            <p className="hint">
                Quand vous cliquez sur son icône, Aegis lit l'adresse de l'onglet ouvert pour proposer
                les connexions de ce site. Cette adresse reste sur votre appareil.
            </p>
        </form>
    );
}
