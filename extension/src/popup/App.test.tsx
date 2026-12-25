import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { installFakeChrome } from "../../test/fake-chrome";
import { UserFacingError } from "../shared/errors";
import { announceStatus, listen, type VaultRequest } from "../shared/messages";
import type { RememberedAccount, VaultStatus } from "../shared/status";
import { App } from "./App";

const UNLOCKED: VaultStatus = { state: "unlocked", email: "me@example.com", entryCount: 2 };

function setup(options: { status?: VaultStatus; account?: RememberedAccount } = {}) {
    const vault = vi.fn<(request: VaultRequest) => VaultStatus | Promise<VaultStatus>>(
        () => options.status ?? { state: "locked" });
    listen("offscreen", vault);
    listen("background", (request) => request.type === "load-account" ? options.account ?? null : undefined);
    render(<App />);
    return { vault, user: userEvent.setup() };
}

beforeEach(() => { installFakeChrome(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("popup", () => {
    test("unlocks with the email and master password", async () => {
        const { vault, user } = setup();
        await user.type(await screen.findByLabelText("Email"), "me@example.com");
        vault.mockReturnValue(UNLOCKED);
        await user.type(screen.getByLabelText("Mot de passe maître"), "secret{Enter}");
        expect(await screen.findByText("Coffre déverrouillé")).toBeInTheDocument();
        expect(screen.getByText("2 éléments")).toBeInTheDocument();
        expect(vault).toHaveBeenCalledWith(expect.objectContaining({ type: "unlock", email: "me@example.com", password: "secret" }));
    });

    test("prefills the last email and puts the cursor on the password", async () => {
        setup({ account: { email: "me@example.com", sessionId: null } });
        expect(await screen.findByLabelText("Email")).toHaveValue("me@example.com");
        expect(screen.getByLabelText("Mot de passe maître")).toHaveFocus();
    });

    test("shows why the unlock failed and clears the password", async () => {
        const { vault, user } = setup({ account: { email: "me@example.com", sessionId: null } });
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
        expect(await screen.findByText("Coffre déverrouillé")).toBeInTheDocument();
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
        await screen.findByText("Coffre déverrouillé");
        announceStatus({ state: "locked" });
        expect(await screen.findByLabelText("Mot de passe maître")).toBeInTheDocument();
    });
});
