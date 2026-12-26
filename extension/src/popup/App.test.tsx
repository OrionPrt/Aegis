import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { installFakeChrome } from "../../test/fake-chrome";
import { UserFacingError } from "../shared/errors";
import { announceStatus, listen, type CopyRequest, type CredentialsRequest, type VaultRequest } from "../shared/messages";
import type { LoginSummary, RememberedAccount, VaultStatus } from "../shared/status";
import { App } from "./App";

const GITHUB: LoginSummary = { id: "1", label: "GitHub", username: "octo", url: "https://github.com", tags: ["dev"], hasPassword: true, hasTotp: true };
const BANK: LoginSummary = { id: "2", label: "Banque", username: "", url: "", tags: [], hasPassword: true, hasTotp: false };
const UNLOCKED: VaultStatus = { state: "unlocked", email: "me@example.com", logins: [GITHUB, BANK] };

function setup(options: { status?: VaultStatus; account?: RememberedAccount; pageUrl?: string } = {}) {
    if (options.pageUrl) fake.activeTab.url = options.pageUrl;
    const fill = vi.fn();
    const vault = vi.fn<(request: VaultRequest | CopyRequest | CredentialsRequest) => VaultStatus | undefined | Promise<VaultStatus>>(
        () => options.status ?? { state: "locked" });
    listen("offscreen", vault);
    listen("background", (request) => {
        if (request.type === "fill") return fill(request.tabId, request.loginId);
        return request.type === "load-account" ? options.account ?? null : undefined;
    });
    render(<App />);
    return { vault, fill, user: userEvent.setup() };
}

let fake: ReturnType<typeof installFakeChrome>;
beforeEach(() => { fake = installFakeChrome(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("popup", () => {
    test("unlocks with the email and master password", async () => {
        const { vault, user } = setup();
        await user.type(await screen.findByLabelText("Email"), "me@example.com");
        vault.mockReturnValue(UNLOCKED);
        await user.type(screen.getByLabelText("Mot de passe maître"), "secret{Enter}");
        expect(await screen.findByText("GitHub")).toBeInTheDocument();
        expect(vault).toHaveBeenCalledWith(expect.objectContaining({ type: "unlock", email: "me@example.com", password: "secret" }));
    });

    test("prefills the last email and puts the cursor on the password", async () => {
        setup({ account: { email: "me@example.com", sessionId: "s1" } });
        expect(await screen.findByLabelText("Email")).toHaveValue("me@example.com");
        expect(screen.getByLabelText("Mot de passe maître")).toHaveFocus();
    });

    test("shows why the unlock failed and clears the password", async () => {
        const { vault, user } = setup({ account: { email: "me@example.com", sessionId: "s1" } });
        const password = await screen.findByLabelText("Mot de passe maître");
        vault.mockImplementation(() => { throw new UserFacingError("Identifiants incorrects."); });
        await user.type(password, "wrong{Enter}");
        expect(await screen.findByRole("alert")).toHaveTextContent("Identifiants incorrects.");
        expect(password).toHaveValue("");
    });

    test("asks for the missing fields without calling the vault", async () => {
        const { vault, user } = setup();
        await user.click(await screen.findByRole("button", { name: "Déverrouiller" }));
        expect(screen.getByRole("alert")).toHaveTextContent("Saisissez votre email");
        expect(vault).not.toHaveBeenCalledWith(expect.objectContaining({ type: "unlock" }));
    });

    test("reopened during an unlock, waits for it and then shows the vault", async () => {
        setup({ status: { state: "unlocking" } });
        expect(await screen.findByRole("button", { name: /Déverrouillage/ })).toBeDisabled();
        announceStatus(UNLOCKED);
        expect(await screen.findByText("GitHub")).toBeInTheDocument();
    });

    test("locks on demand", async () => {
        const { vault, user } = setup({ status: UNLOCKED });
        const button = await screen.findByRole("button", { name: "Verrouiller" });
        vault.mockReturnValue({ state: "locked" });
        await user.click(button);
        expect(await screen.findByLabelText("Mot de passe maître")).toBeInTheDocument();
        expect(vault).toHaveBeenCalledWith(expect.objectContaining({ type: "lock" }));
    });

    test("shows the form as soon as the vault locks itself", async () => {
        setup({ status: UNLOCKED });
        await screen.findByText("GitHub");
        announceStatus({ state: "locked" });
        expect(await screen.findByLabelText("Mot de passe maître")).toBeInTheDocument();
    });

    test("shows at once the vault already read, then what changed elsewhere", async () => {
        const { vault } = setup({ status: UNLOCKED });
        await screen.findByText("GitHub");
        await vi.waitFor(() => expect(vault).toHaveBeenCalledWith(expect.objectContaining({ type: "sync" })));
        announceStatus({ ...UNLOCKED, logins: [BANK] });
        await vi.waitFor(() => expect(screen.queryByText("GitHub")).not.toBeInTheDocument());
        expect(screen.getByText("Banque")).toBeInTheDocument();
    });

    test("keeps the list usable when Aegis cannot be reached", async () => {
        const { vault } = setup();
        vault.mockImplementation((request) => {
            if (request.type === "sync") throw new UserFacingError("Impossible de joindre Aegis.");
            return UNLOCKED;
        });
        expect(await screen.findByRole("alert")).toHaveTextContent("Impossible de joindre Aegis.");
        expect(screen.getByText("GitHub")).toBeInTheDocument();
    });

    test("searches by name, username, address or tag", async () => {
        const { user } = setup({ status: UNLOCKED });
        const search = await screen.findByRole("searchbox");
        expect(search).toHaveFocus();
        for (const query of ["git", "OCTO", "github.com", " dev "]) {
            await user.clear(search);
            await user.type(search, query);
            expect(screen.getByText("GitHub")).toBeInTheDocument();
            expect(screen.queryByText("Banque")).not.toBeInTheDocument();
        }
        await user.type(search, "zzz");
        expect(screen.getByText("Aucun résultat.")).toBeInTheDocument();
    });

    test("only offers to copy the fields that exist", async () => {
        setup({ status: UNLOCKED });
        await screen.findByText("GitHub");
        const names = screen.getAllByRole("button", { name: /^Copier/ }).map((b) => b.getAttribute("aria-label"));
        expect(names).toEqual([
            "Copier le code 2FA de GitHub", "Copier l'identifiant de GitHub", "Copier le mot de passe de GitHub",
            "Copier le mot de passe de Banque",
        ]);
    });

    test("asks for a copy by id and confirms it", async () => {
        const { vault, user } = setup({ status: UNLOCKED });
        await user.click(await screen.findByRole("button", { name: "Copier le code 2FA de GitHub" }));
        expect(await screen.findByText(/^Copié/)).toBeInTheDocument();
        expect(vault).toHaveBeenCalledWith(expect.objectContaining({ type: "copy", loginId: "1", field: "totp" }));
    });

    test("says why a copy failed", async () => {
        const { vault, user } = setup({ status: UNLOCKED });
        const button = await screen.findByRole("button", { name: "Copier le mot de passe de Banque" });
        vault.mockImplementation(() => { throw new UserFacingError("Ce champ est vide."); });
        await user.click(button);
        expect(await screen.findByRole("alert")).toHaveTextContent("Ce champ est vide.");
        expect(screen.queryByText(/^Copié/)).not.toBeInTheDocument();
    });

    test("offers first, and only for them, to fill the logins of the page", async () => {
        const close = vi.spyOn(window, "close").mockImplementation(() => {});
        const other = { ...BANK, id: "3", label: "Autre", url: "https://github.com.evil.com" };
        const { fill, user } = setup({ status: { ...UNLOCKED, logins: [BANK, other, GITHUB] }, pageUrl: "https://github.com/login" });
        const button = await screen.findByRole("button", { name: /^Remplir/ });
        expect(button).toHaveAccessibleName("Remplir avec GitHub");
        expect(screen.getByRole("heading", { name: "Pour github.com" })).toBeInTheDocument();
        expect(screen.getAllByRole("listitem").map((li) => li.querySelector(".login-label")?.textContent))
            .toEqual(["GitHub", "Banque", "Autre"]);
        await user.click(button);
        expect(fill).toHaveBeenCalledWith(7, "1");
        await vi.waitFor(() => expect(close).toHaveBeenCalled());
    });

    test("stays open to say why the page was not filled", async () => {
        const close = vi.spyOn(window, "close").mockImplementation(() => {});
        close.mockClear();
        const { fill, user } = setup({ status: UNLOCKED, pageUrl: "https://github.com/login" });
        fill.mockImplementation(() => { throw new UserFacingError("Aucun champ de connexion trouvé."); });
        await user.click(await screen.findByRole("button", { name: "Remplir avec GitHub" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("Aucun champ de connexion trouvé.");
        expect(close).not.toHaveBeenCalled();
    });

    test("offers to fill nothing on a page it cannot read", async () => {
        setup({ status: UNLOCKED });
        await screen.findByText("GitHub");
        expect(screen.queryByRole("button", { name: /^Remplir/ })).not.toBeInTheDocument();
    });

    test("says what it reads and links to the privacy policy before any unlock", async () => {
        setup();
        expect(await screen.findByText(/Aegis lit l'adresse de l'onglet ouvert/)).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Confidentialité" })).toHaveAttribute("href", "https://aegis.test/privacy");
    });

    test("a slow sync that fails after locking shows nothing on the form", async () => {
        const { vault, user } = setup();
        let failSync!: (reason: unknown) => void;
        vault.mockImplementation((request) => {
            if (request.type === "sync") return new Promise((_resolve, reject) => { failSync = reject; });
            return request.type === "lock" ? { state: "locked" } : UNLOCKED;
        });
        await user.click(await screen.findByRole("button", { name: "Verrouiller" }));
        await screen.findByLabelText("Mot de passe maître");
        failSync(new UserFacingError("Impossible de joindre Aegis."));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    test("an error about the list disappears when the vault locks itself", async () => {
        const { vault } = setup();
        vault.mockImplementation((request) => {
            if (request.type === "sync") throw new UserFacingError("Impossible de joindre Aegis.");
            return UNLOCKED;
        });
        await screen.findByRole("alert");
        announceStatus({ state: "locked" });
        await screen.findByLabelText("Mot de passe maître");
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
});
