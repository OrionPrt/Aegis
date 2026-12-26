import type { Page } from "@playwright/test";
import { addLoginEntry, registerViaUi, uniqueEmail } from "../../frontend/e2e/helpers.js";
import { expect, test } from "./fixtures.js";

const PASSWORD = "ExtensionTestPassw0rd!";

async function unlock(popup: Page, email: string, password: string): Promise<void> {
    await popup.getByLabel("Email").fill(email);
    await popup.getByLabel("Mot de passe maître").fill(password);
    await popup.getByRole("button", { name: "Déverrouiller" }).click();
}

/** Ajoute une connexion sur le site et attend qu'elle soit enregistrée. */
async function saveOnSite(site: Page, label: string, username: string, password: string): Promise<void> {
    const saved = site.waitForResponse((r) => r.url().endsWith("/api/vault") && r.request().method() === "PUT");
    await addLoginEntry(site, label, username, password);
    expect((await saved).ok()).toBe(true);
}

test("unlocks the vault saved by the website, stays unlocked between popups, then locks", async ({ context, openPopup }) => {
    const site = await context.newPage();
    const email = uniqueEmail("extension");
    await registerViaUi(site, email, PASSWORD);
    await saveOnSite(site, "Banque", "me@example.com", "BankSecretPassw0rd!");

    // Mauvais mot de passe : refusé, le coffre reste fermé.
    const popup = await openPopup();
    await unlock(popup, email, "wrong password");
    await expect(popup.getByRole("alert")).toHaveText("Identifiants incorrects.");

    await unlock(popup, email, PASSWORD);
    await expect(popup.getByText("Banque")).toBeVisible();

    // Fermer le popup ne verrouille pas ; seuls l'email et l'id de session
    // sont sur le disque. Rouvrir montre ce qui a été ajouté sur le site.
    await popup.close();
    await saveOnSite(site, "Forum", "forumuser", "ForumPassw0rd!");
    const reopened = await openPopup();
    await expect(reopened.getByText("Banque")).toBeVisible();
    await expect(reopened.getByText("Forum", { exact: true })).toBeVisible();
    const stored = await reopened.evaluate(() => chrome.storage.local.get());
    expect(stored).toEqual({ account: { email, sessionId: expect.any(String) } });

    // L'extension a sa propre session, à côté de celle du site.
    await site.locator('.nav-item:has-text("Sécurité")').click();
    await expect(site.getByText("2 sessions actives")).toBeVisible();
    await expect(site.getByText(/^Extension · Chrome/)).toBeVisible();

    // Verrouiller ferme la session de l'extension et laisse celle du site.
    await reopened.getByRole("button", { name: "Verrouiller" }).click();
    await expect(reopened.getByLabel("Email")).toHaveValue(email);
    await expect.poll(() => reopened.evaluate(() => chrome.storage.local.get()))
        .toEqual({ account: { email, sessionId: null } });
    await site.locator(".sp-back").click();
    await site.locator('.nav-item:has-text("Sécurité")').click();
    await expect(site.getByText("1 session active", { exact: true })).toBeVisible();
    await expect(site.getByText(/^Extension · Chrome/)).toHaveCount(0);
});

test("finds a login and copies its password", async ({ context, openPopup }) => {
    await context.grantPermissions(["clipboard-read"], { origin: "http://localhost:5173" });
    const site = await context.newPage();
    const email = uniqueEmail("extension-copy");
    await registerViaUi(site, email, PASSWORD);
    await saveOnSite(site, "Banque", "me@example.com", "BankSecretPassw0rd!");
    await saveOnSite(site, "Forum", "forumuser", "Forum é€ Passw0rd!");

    const popup = await openPopup();
    await unlock(popup, email, PASSWORD);
    await popup.getByRole("searchbox").fill("forumu");
    await expect(popup.getByText("Banque")).toHaveCount(0);
    await popup.getByRole("button", { name: "Copier le mot de passe de Forum" }).click();
    await expect(popup.getByText(/^Copié/)).toBeAttached();

    await site.bringToFront();
    expect(await site.evaluate(() => navigator.clipboard.readText())).toBe("Forum é€ Passw0rd!");
});

test("revoking its session from the website locks the extension when it is next opened", async ({ context, openPopup }) => {
    const site = await context.newPage();
    const email = uniqueEmail("extension-revoke");
    await registerViaUi(site, email, PASSWORD);
    const popup = await openPopup();
    await unlock(popup, email, PASSWORD);
    await expect(popup.getByRole("searchbox")).toBeVisible();
    await popup.close();

    await site.locator('.nav-item:has-text("Sécurité")').click();
    await site.getByTitle("Révoquer cette session").click();
    await expect(site.getByText("1 session active", { exact: true })).toBeVisible();

    const reopened = await openPopup();
    await expect(reopened.getByRole("alert")).toContainText("Votre session a été fermée");
    await expect(reopened.getByLabel("Mot de passe maître")).toBeVisible();
});

test("locking the computer locks the vault", async ({ context, openPopup, worker }) => {
    const site = await context.newPage();
    const email = uniqueEmail("extension-os-lock");
    await registerViaUi(site, email, PASSWORD);
    const popup = await openPopup();
    await unlock(popup, email, PASSWORD);
    await expect(popup.getByRole("searchbox")).toBeVisible();

    // Chrome n'offre pas de verrouiller l'ordinateur depuis un test : on émet
    // l'événement lui-même, dans le vrai service worker.
    await worker.evaluate(() => {
        const event = chrome.idle.onStateChanged as unknown as { dispatch: (state: string) => void };
        event.dispatch("locked");
    });
    await expect(popup.getByLabel("Mot de passe maître")).toBeVisible();
});
