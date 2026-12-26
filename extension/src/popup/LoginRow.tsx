import { Check, KeyRound, ShieldCheck, User } from "lucide-react";
import type { CopyableField, LoginSummary } from "../shared/status";

// Le 2FA, plus rare, d'abord : les deux autres restent alignés d'une ligne à l'autre.
const FIELDS = [
    { field: "totp",     label: "le code 2FA",     Icon: ShieldCheck, has: (l: LoginSummary) => l.hasTotp },
    { field: "username", label: "l'identifiant",   Icon: User,        has: (l: LoginSummary) => !!l.username },
    { field: "password", label: "le mot de passe", Icon: KeyRound,    has: (l: LoginSummary) => l.hasPassword },
] as const;

interface LoginRowProps {
    login: LoginSummary;
    copied: CopyableField | null;
    onCopy: (loginId: string, field: CopyableField) => void;
    /** Absent si la connexion n'est pas celle de la page ouverte. */
    onFill?: () => void;
}

export function LoginRow({ login, copied, onCopy, onFill }: LoginRowProps) {
    return (
        <li className="login">
            <div className="login-text">
                <span className="login-label" title={login.label}>{login.label}</span>
                <span className="login-username" title={login.username}>{login.username}</span>
            </div>
            {onFill && (login.username || login.hasPassword) && (
                <button type="button" className="primary fill" aria-label={`Remplir avec ${login.label}`} onClick={onFill}>
                    Remplir
                </button>
            )}
            {FIELDS.filter(({ has }) => has(login)).map(({ field, label, Icon }) => (
                <button
                    key={field} type="button" className={`icon-btn ${copied === field ? "copied" : ""}`}
                    title={`Copier ${label}`} aria-label={`Copier ${label} de ${login.label}`}
                    onClick={() => onCopy(login.id, field)}
                >
                    {copied === field ? <Check size={16} aria-hidden /> : <Icon size={16} aria-hidden />}
                </button>
            ))}
        </li>
    );
}
