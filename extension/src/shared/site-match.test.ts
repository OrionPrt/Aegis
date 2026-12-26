import { describe, expect, test } from "vitest";
import { matchSite, splitByPage } from "./site-match";
import type { LoginSummary } from "./status";

describe("matchSite", () => {
    test.each([
        ["same host", "https://github.com/login", "https://github.com/session?x=1", "exact"],
        ["address saved without a scheme", "github.com", "https://github.com/login", "exact"],
        ["uppercase address", "HTTPS://GitHub.com", "https://github.com/", "exact"],
        ["other host of the domain", "https://google.com", "https://accounts.google.com/", "domain"],
        ["two subdomains", "https://mail.google.com", "https://accounts.google.com/", "domain"],
        ["composite suffix", "https://www.bbc.co.uk", "https://account.bbc.co.uk/", "domain"],
        ["other port of a public domain", "https://example.com", "https://example.com:8443/", "exact"],
        ["site that moved to HTTPS", "http://example.com", "https://example.com/", "exact"],
        ["site saved in HTTP", "http://example.com", "http://example.com/", "exact"],
        ["local server", "http://localhost:3000", "http://localhost:3000/login", "exact"],
        ["IP address", "https://192.168.1.10", "https://192.168.1.10/", "exact"],
        ["local network name", "https://nas.lan", "https://nas.lan/", "exact"],
        ["accented domain", "https://café.fr", "https://www.xn--caf-dma.fr/", "domain"],
    ])("accepts: %s", (_name, entry, page, expected) => {
        expect(matchSite(entry, page)).toBe(expected);
    });

    test.each([
        ["another site", "https://github.com", "https://evil.example/"],
        ["real address used as a prefix", "https://github.com", "https://github.com.evil.com/"],
        ["real address used as a suffix", "https://github.com", "https://evilgithub.com/"],
        ["real address in the path", "https://github.com", "https://evil.com/github.com"],
        ["real address in the credentials", "https://github.com", "https://github.com@evil.com/"],
        ["lookalike letters", "https://apple.com", "https://аpple.com/"],
        ["two sites sharing a public suffix", "https://bbc.co.uk", "https://evil.co.uk/"],
        ["two customers of the same host", "https://alice.github.io", "https://bob.github.io/"],
        ["the host of a customer site", "https://alice.github.io", "https://github.io/"],
        ["HTTP page for an HTTPS login", "https://example.com", "http://example.com/"],
        ["HTTP page for an address without a scheme", "example.com", "http://example.com/"],
        ["other port of a local server", "http://localhost:3000", "http://localhost:5173/"],
        ["other machine of the local network", "https://nas.lan", "https://box.lan/"],
        ["other machine under a local name", "https://a.corp.lan", "https://b.corp.lan/"],
        ["other IP address", "https://192.168.1.10", "https://192.168.1.11/"],
        ["no saved address", "", "https://github.com/"],
        ["unreadable saved address", "https://", "https://github.com/"],
        ["saved script", "javascript:alert(1)", "https://github.com/"],
        ["browser page", "https://github.com", "chrome://settings/"],
        ["local file", "https://github.com", "file:///home/me/github.com.html"],
        ["blob page", "https://github.com", "blob:https://github.com/1234"],
    ])("refuses: %s", (_name, entry, page) => {
        expect(matchSite(entry, page)).toBeNull();
    });
});

describe("splitByPage", () => {
    const login = (id: string, url: string): LoginSummary =>
        ({ id, url, label: id, username: "", tags: [], hasPassword: true, hasTotp: false });
    const logins = [login("bank", "https://bank.com"), login("mail", "https://mail.google.com"), login("accounts", "https://accounts.google.com")];
    const ids = (list: LoginSummary[]) => list.map(({ id }) => id);

    test("puts the exact host first and keeps the vault's order otherwise", () => {
        const { matching, others } = splitByPage(logins, "https://accounts.google.com/signin");
        expect(ids(matching)).toEqual(["accounts", "mail"]);
        expect(ids(others)).toEqual(["bank"]);
    });

    test("matches nothing without a readable page", () => {
        expect(splitByPage(logins, null)).toEqual({ matching: [], others: logins });
    });
});
