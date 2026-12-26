/**
 * Messages entre les trois contextes de l'extension :
 *
 *   popup ──► offscreen        déverrouiller, verrouiller, lire l'état, copier
 *   background ──► offscreen   lire de quoi remplir une page
 *   popup, offscreen ──► background   ce que seul le service worker peut faire
 *   offscreen ──► popup        changement d'état
 *
 * chrome.runtime.sendMessage diffuse à tous les contextes : `target` désigne
 * le destinataire, les autres ignorent le message.
 */

import { UserFacingError, reportError } from "./errors";
import type { CopyableField, Credentials, RememberedAccount, VaultStatus } from "./status";

export type VaultRequest =
    | { type: "status" }
    | { type: "sync" }
    | { type: "unlock"; email: string; password: string }
    | { type: "lock" };

export interface CopyRequest { type: "copy"; loginId: string; field: CopyableField; }

export interface CredentialsRequest { type: "credentials"; loginId: string; pageUrl: string; }

export type BackgroundRequest =
    | { type: "ensure-offscreen" }
    | { type: "fill"; tabId: number; loginId: string }
    | { type: "load-account" }
    | { type: "save-account"; account: RememberedAccount }
    | { type: "forget-session"; sessionId: string };

export interface StatusChanged { type: "status-changed"; status: VaultStatus; }

interface Requests {
    offscreen:  VaultRequest | CopyRequest | CredentialsRequest;
    background: BackgroundRequest;
    popup:      StatusChanged;
}
type Target = keyof Requests;

type Reply = { ok: true; value: unknown } | { ok: false; message: string };

function isFor(target: Target, message: unknown): boolean {
    return typeof message === "object" && message !== null && (message as { target?: unknown }).target === target;
}

/**
 * Vrai si l'expéditeur est une page ou le service worker de l'extension. Un
 * script injecté dans un site porte le même id d'extension, mais l'adresse du
 * site : il n'a pas à parler au coffre.
 */
export function isTrustedSender(sender: chrome.runtime.MessageSender): boolean {
    return sender.id === chrome.runtime.id
        && sender.url !== undefined
        && sender.url.startsWith(chrome.runtime.getURL(""));
}

/** Traite les messages adressés à `target`. Retourne la fonction d'arrêt. */
export function listen<T extends Target>(target: T, handle: (request: Requests[T]) => unknown): () => void {
    function onMessage(
        message: unknown,
        sender: chrome.runtime.MessageSender,
        sendResponse: (reply: Reply) => void,
    ): boolean {
        if (!isFor(target, message) || !isTrustedSender(sender)) return false;
        Promise.resolve()
            .then(() => handle(message as Requests[T]))
            .then(
                (value) => sendResponse({ ok: true, value }),
                (err: unknown) => sendResponse({ ok: false, message: reportError(err) }),
            );
        return true; // réponse asynchrone
    }
    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
}

async function send<T extends Target>(target: T, request: Requests[T]): Promise<unknown> {
    const reply = await chrome.runtime.sendMessage({ ...request, target }) as Reply | undefined;
    if (!reply) throw new Error(`Aucune réponse de « ${target} ».`);
    if (!reply.ok) throw new UserFacingError(reply.message);
    return reply.value;
}

/** Ces demandes répondent par l'état à jour du coffre. */
export async function askVault(request: VaultRequest): Promise<VaultStatus> {
    return await send("offscreen", request) as VaultStatus;
}

/** Le document offscreen écrit lui-même dans le presse-papiers. */
export async function copyField(loginId: string, field: CopyableField): Promise<void> {
    await send("offscreen", { type: "copy", loginId, field });
}

/** Refusé si la connexion n'est pas enregistrée pour cette page. */
export async function readCredentials(loginId: string, pageUrl: string): Promise<Credentials> {
    return await send("offscreen", { type: "credentials", loginId, pageUrl }) as Credentials;
}

/** Le service worker remplit la page : rien ne revient au popup. */
export async function fillTab(tabId: number, loginId: string): Promise<void> {
    await send("background", { type: "fill", tabId, loginId });
}

export async function ensureOffscreen(): Promise<void> {
    await send("background", { type: "ensure-offscreen" });
}

export async function loadAccount(): Promise<RememberedAccount | null> {
    return await send("background", { type: "load-account" }) as RememberedAccount | null;
}

export async function saveAccount(account: RememberedAccount): Promise<void> {
    await send("background", { type: "save-account", account });
}

export async function forgetSession(sessionId: string): Promise<void> {
    await send("background", { type: "forget-session", sessionId });
}

/** Prévient le popup s'il est ouvert ; fermé, il lira l'état à sa prochaine ouverture. */
export function announceStatus(status: VaultStatus): void {
    const message = { type: "status-changed", status, target: "popup" } satisfies StatusChanged & { target: Target };
    chrome.runtime.sendMessage(message).catch(() => { /* popup fermé : aucun destinataire */ });
}
