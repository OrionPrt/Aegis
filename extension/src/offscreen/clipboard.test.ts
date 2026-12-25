import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { copySecret } from "./clipboard";

let clipboard: string;
let allowed: boolean;

beforeEach(() => {
    vi.useFakeTimers();
    clipboard = "";
    allowed = true;
    // jsdom n'implémente pas execCommand : même enchaînement que Chrome.
    document.execCommand = () => {
        if (!allowed) return false;
        const event = Object.assign(new Event("copy"), {
            clipboardData: { setData: (_type: string, value: string) => { clipboard = value; } },
        });
        document.dispatchEvent(event);
        return true;
    };
});
afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); });

test("clears the clipboard 30 seconds after the copy", () => {
    copySecret("secret");
    expect(clipboard).toBe("secret");
    vi.advanceTimersByTime(29_999);
    expect(clipboard).toBe("secret");
    vi.advanceTimersByTime(1);
    expect(clipboard).toBe("");
});

test("a second copy gets its own 30 seconds", () => {
    copySecret("first");
    vi.advanceTimersByTime(20_000);
    copySecret("second");
    vi.advanceTimersByTime(20_000);
    expect(clipboard).toBe("second");
    vi.advanceTimersByTime(10_000);
    expect(clipboard).toBe("");
});

test("says so when Chrome refuses the copy", () => {
    allowed = false;
    expect(() => copySecret("secret")).toThrow("Copie impossible");
});
