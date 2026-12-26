import type { Page } from "@playwright/test";
import { registerViaUi, uniqueEmail } from "../../frontend/e2e/helpers.js";
import { expect, test } from "./fixtures.js";

const PASSWORD = "ExtensionTestPassw0rd!";
const SHOP = { username: "client@example.com", password: "Shop é€ Passw0rd!" };

async function saveOnSite(site: Page, label: string, username: string, password: string, url: string): Promise<void> {
    const saved = site.waitForResponse((r) => r.url().endsWith("/api/vault") && r.request().method() === "PUT");
    await site.click('button:has-text("Ajouter")');
    await site.fill("#modal-label", label);
    await site.fill("#modal-username", username);
    await site.fill("#modal-password", password);
    await site.fill("#modal-url", url);
    await site.click('button[type="submit"]:has-text("Ajouter")');
    expect((await saved).ok()).toBe(true);
}

async function unlock(popup: Page, email: string): Promise<void> {
    await popup.getByLabel("Email").fill(email);
    await popup.getByLabel("Mot de passe maître").fill(PASSWORD);
    await popup.getByRole("button", { name: "Déverrouiller" }).click();
    await expect(popup.getByRole("searchbox")).toBeVisible();
    await popup.close();
}

test("fills a real React login page, which then accepts it", async ({ context, openPopup, clickIcon }) => {
    const site = await context.newPage();
    const email = uniqueEmail("extension-fill");
    await registerViaUi(site, email, PASSWORD);
    await saveOnSite(site, "Aegis", email, PASSWORD, "http://localhost:5173");
    await unlock(await openPopup(), email);

    await site.locator('button[title="Déconnexion"]').first().click();
    await site.waitForURL("**/login");
    const popup = await clickIcon(site);
    await popup.click("Remplir avec Aegis");
    await expect(site.locator("#email")).toHaveValue(email);
    await expect(site.locator("#password")).toHaveValue(PASSWORD);
    await expect.poll(popup.isOpen).toBe(false);

    // Rien n'est envoyé à la place de l'utilisateur.
    expect(new URL(site.url()).pathname).toBe("/login");
    await site.click('button[type="submit"]');
    await site.waitForURL("**/vault");
});

test("fills each step of a site, never its iframes, and offers nothing elsewhere", async ({ context, openPopup, clickIcon }) => {
    // Adresses interceptées : aucune requête ne sort de la machine.
    const pages: Record<string, string> = {
        "https://login.aegis-shop.com/": `<input id="user" name="username"><iframe src="/frame"></iframe>`,
        "https://login.aegis-shop.com/frame": `<form><input id="user"><input id="pass" type="password"></form>`,
        // Leurres : hors de l'écran, sans taille, dans un panneau replié.
        "https://login.aegis-shop.com/password": `
            <div style="height:0;overflow:hidden"><form><input class="decoy" type="password"></form></div>
            <form><input class="decoy" type="password" style="position:absolute;left:-9999px">
            <input class="decoy" type="password" style="width:0;height:0;padding:0;border:0"><input id="pass" type="password"></form><iframe src="/frame"></iframe>`,
        "https://login.aegis-shop.com/empty": `<p>Bienvenue</p><iframe src="/frame"></iframe>`,
        "https://aegis-shop.com.evil.com/": `<form><input id="user"><input id="pass" type="password"></form>`,
        "http://login.aegis-shop.com/": `<form><input id="user"><input id="pass" type="password"></form>`,
    };
    await context.route(/aegis-shop\.com/, (route) =>
        route.fulfill({ contentType: "text/html", body: pages[route.request().url()] ?? "" }));

    const site = await context.newPage();
    const email = uniqueEmail("extension-steps");
    await registerViaUi(site, email, PASSWORD);
    await saveOnSite(site, "Boutique", SHOP.username, SHOP.password, "https://www.aegis-shop.com");
    await unlock(await openPopup(), email);
    const shop = await context.newPage();
    const frame = shop.frameLocator("iframe");

    await shop.goto("https://login.aegis-shop.com/");
    await (await clickIcon(shop)).click("Remplir avec Boutique");
    await expect(shop.locator("#user")).toHaveValue(SHOP.username);
    await expect(frame.locator("#user")).toHaveValue("");
    await expect(frame.locator("#pass")).toHaveValue("");

    await shop.goto("https://login.aegis-shop.com/password");
    await (await clickIcon(shop)).click("Remplir avec Boutique");
    await expect(shop.locator("#pass")).toHaveValue(SHOP.password);
    for (const decoy of await shop.locator(".decoy").all()) await expect(decoy).toHaveValue("");
    await expect(frame.locator("#pass")).toHaveValue("");

    await shop.goto("https://login.aegis-shop.com/empty");
    const refused = await clickIcon(shop);
    await refused.click("Remplir avec Boutique");
    await expect.poll(refused.text).toContain("Aucun champ de connexion trouvé");
    await expect(frame.locator("#pass")).toHaveValue("");

    for (const url of ["https://aegis-shop.com.evil.com/", "http://login.aegis-shop.com/"]) {
        await shop.goto(url);
        const popup = await clickIcon(shop);
        await expect.poll(popup.text).toContain("Boutique");
        expect(await popup.pageUrl()).toBe(url); // elle connaît la page, et refuse
        await shop.waitForTimeout(500); // le temps de l'afficher
        expect(await popup.text()).not.toContain("Remplir");
    }
});
