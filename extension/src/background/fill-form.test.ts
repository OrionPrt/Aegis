import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fillLoginForm } from "./fill-form";

const CREDENTIALS = { username: "octo", password: "S3cret" };

/**
 * jsdom ne calcule pas de mise en page : est masqué ce qui porte `hidden`, et
 * les tailles viennent du style écrit dans l'élément.
 */
beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const { left, width, height } = (this as HTMLElement).style;
        const px = (value: string, fallback: number) => value === "" ? fallback : parseInt(value, 10);
        return new DOMRect(px(left, 10), 10, px(width, 100), px(height, 20));
    });
    HTMLInputElement.prototype.checkVisibility = function (this: HTMLElement) { return this.closest("[hidden]") === null; };
});
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ""; });

function fill(html: string, credentials = CREDENTIALS): { filled: boolean; values: Record<string, string> } {
    document.body.innerHTML = html;
    const filled = fillLoginForm(credentials);
    const written = [...document.querySelectorAll("input")].filter((input) => input.value !== "");
    return { filled, values: Object.fromEntries(written.map((input) => [input.id, input.value])) };
}
const BOTH = { u: "octo", p: "S3cret" };

describe("fillLoginForm", () => {
    test.each([
        ["a plain form", `<form><input id="u"><input id="p" type="password"></form>`],
        ["fields without a form", `<input id="q" type="search"><input id="u" name="login"><input id="p" type="password">`],
        ["a header search field", `<form><input id="q" name="search"></form><form><input id="u" type="email"><input id="p" type="password"></form>`],
        ["hidden decoys", `<form><input id="u" name="user"><input id="h" name="username" hidden><input id="d" type="password" hidden><input id="p" type="password"></form>`],
        ["an off-screen decoy", `<form><input id="d" type="password" style="left:-9999px"><input id="u" name="user"><input id="p" type="password"></form>`],
        ["an empty-sized decoy", `<form><input id="u" name="user"><input id="h" name="user_hp" style="width:0;height:0"><input id="p" type="password"></form>`],
        ["a collapsed panel first", `<div style="height:0;overflow:hidden"><form><input id="a"><input id="b" type="password"></form></div><form><input id="u"><input id="p" type="password"></form>`],
        ["disabled and read-only fields", `<form><input id="u"><input id="r" readonly><fieldset disabled><input id="d" type="password"></fieldset><input id="p" type="password"></form>`],
        ["a customer number", `<form><input id="u" name="numclient" type="tel"><input id="p" type="password"></form>`],
        ["a code on the same form", `<form><input id="u" name="user"><input id="c" name="x" autocomplete="one-time-code"><input id="p" type="password"></form>`],
        ["a sign-up form first", `<form><input id="n"><input id="a" type="password"><input id="b" type="password"></form><form><input id="u"><input id="p" type="password"></form>`],
        ["a labelled sign-up form first", `<form><input id="n"><input id="a" type="password" autocomplete="new-password"></form><form><input id="u"><input id="p" type="password"></form>`],
        ["a labelled login form last", `<form><input id="n"><input id="a" type="password"></form><form><input id="u"><input id="p" type="password" autocomplete="section-x current-password"></form>`],
        ["a sign-up form with several texts", `<form><input id="u" name="username"><input id="n" name="city"><input id="p" type="password"></form>`],
    ])("fills %s", (_name, html) => {
        expect(fill(html)).toEqual({ filled: true, values: BOTH });
    });

    test("prefers the form the user was in", () => {
        document.body.innerHTML = `<form><input id="a"><input id="b" type="password"></form><form><input id="u"><input id="p" type="password"></form>`;
        document.querySelector<HTMLInputElement>("#u")!.focus();
        fillLoginForm(CREDENTIALS);
        expect([...document.querySelectorAll("input")].map(({ value }) => value)).toEqual(["", "", "octo", "S3cret"]);
    });

    test.each([
        ["the username step", `<input id="q" placeholder="Search users"><input id="u" type="email">`, { u: "octo" }],
        ["the username step, next to a newsletter", `<input id="n" type="email"><input id="u" autocomplete="username webauthn">`, { u: "octo" }],
        ["the username step, after an unlabelled newsletter", `<input id="n" type="email"><form><input id="u" name="username"></form>`, { u: "octo" }],
        ["the email step, after a newsletter", `<input id="n" type="email" placeholder="Newsletter"><input id="u" type="email">`, { u: "octo" }],
        ["a French username step", `<input id="u" name="pseudo">`, { u: "octo" }],
        ["the password step", `<form><input id="p" type="password"></form>`, { p: "S3cret" }],
        ["the password step, with an unrelated field", `<input id="x" name="city"><input id="p" type="password">`, { p: "S3cret" }],
    ])("fills only %s", (_name, html, values) => {
        expect(fill(html)).toEqual({ filled: true, values });
    });

    test.each([
        ["no field", `<p>Bonjour</p>`],
        ["only a search field", `<input id="q" name="search_account">`],
        ["only a code", `<input id="c" type="password" autocomplete="one-time-code">`],
        ["only a card code", `<input id="c" type="password" autocomplete="cc-csc">`],
        ["only a new password", `<input id="a" type="password" autocomplete="new-password">`],
    ])("fills nothing with %s", (_name, html) => {
        expect(fill(html)).toEqual({ filled: false, values: {} });
    });

    test("leaves alone the field whose value is missing", () => {
        const html = `<form><input id="u"><input id="p" type="password" value="typed"></form>`;
        expect(fill(html, { username: "octo", password: "" })).toEqual({ filled: true, values: { u: "octo", p: "typed" } });
        expect(fill(`<form><input id="u"><input id="p" type="password"></form>`, { username: "", password: "" }).filled).toBe(false);
    });

    test("finds fields inside web components", () => {
        document.body.innerHTML = "<div></div>";
        const root = document.querySelector("div")!.attachShadow({ mode: "open" });
        root.innerHTML = `<form><input id="u"><input id="p" type="password"></form>`;
        expect(fillLoginForm(CREDENTIALS)).toBe(true);
        expect(root.querySelector<HTMLInputElement>("#p")!.value).toBe("S3cret");
    });

    test("tells the page about the change, but never submits", () => {
        document.body.innerHTML = `<form><input id="u"><input id="p" type="password"><button>Go</button></form>`;
        const seen: string[] = [];
        const submitted = vi.fn();
        document.querySelector("form")!.addEventListener("submit", submitted);
        for (const type of ["input", "change"]) {
            document.addEventListener(type, (e) => { seen.push(`${type}:${(e.target as HTMLElement).id}`); }, { signal: AbortSignal.timeout(1000) });
        }
        fillLoginForm(CREDENTIALS);
        expect(seen).toEqual(["input:u", "change:u", "input:p", "change:p"]);
        expect(submitted).not.toHaveBeenCalled();
    });

    // Chrome n'en transmet que le texte : une dépendance extérieure casserait
    // le remplissage sans qu'aucun autre test ici ne le voie.
    test("still works once reduced to its source text", () => {
        document.body.innerHTML = `<form><input id="u"><input id="p" type="password"></form>`;
        const rebuilt = new Function(`return (${fillLoginForm.toString()})`)() as typeof fillLoginForm;
        expect(rebuilt(CREDENTIALS)).toBe(true);
    });
});
