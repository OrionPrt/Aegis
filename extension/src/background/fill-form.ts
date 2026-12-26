import type { Credentials } from "../shared/status";

/**
 * Injectée dans la page : Chrome n'en transmet que le texte, elle ne peut donc
 * rien utiliser qui soit défini hors d'elle. Elle tourne à part du code du
 * site, qui ne voit que ce qui est écrit dans les champs. N'envoie jamais le
 * formulaire. Retourne vrai si au moins un champ a été rempli.
 */
export function fillLoginForm({ username, password }: Credentials): boolean {
    const USERNAME_HINT = /user|login|identifi|pseudo|account|compte/i;
    const EMAIL_HINT = /e-?mail|courriel/i;
    const UNRELATED_HINT = /search|recherche|newsletter/i;
    const MIN_VISIBLE_PX = 5;

    /** Dans l'ordre de la page, composants web (shadow DOM ouvert) compris. */
    function inputsOf(root: Document | ShadowRoot): HTMLInputElement[] {
        return [...root.querySelectorAll("*")].flatMap((el) => [
            ...(el instanceof HTMLInputElement ? [el] : []),
            ...(el.shadowRoot ? inputsOf(el.shadowRoot) : []),
        ]);
    }
    /**
     * Des sites cachent des champs leurres hors de l'écran ou dans un bloc
     * réduit à rien ; checkVisibility les croit visibles.
     */
    function isOnPage(input: HTMLInputElement): boolean {
        const { width, height, right, bottom } = input.getBoundingClientRect();
        if (width < MIN_VISIBLE_PX || height < MIN_VISIBLE_PX) return false;
        if (right + scrollX <= 0 || bottom + scrollY <= 0) return false;
        for (let parent = input.parentElement; parent; parent = parent.parentElement) {
            const box = parent.getBoundingClientRect();
            const isCollapsed = box.width < MIN_VISIBLE_PX || box.height < MIN_VISIBLE_PX;
            if (isCollapsed && /hidden|clip/.test(getComputedStyle(parent).overflow)) return false;
        }
        return true;
    }
    const isUsable = (input: HTMLInputElement): boolean =>
        !input.matches(":disabled") && !input.readOnly
        && input.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        && isOnPage(input);
    const purposesOf = (input: HTMLInputElement): string[] =>
        (input.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/);
    const isFor = (input: HTMLInputElement, purpose: string): boolean => purposesOf(input).includes(purpose);
    const isCodeOrCard = (input: HTMLInputElement): boolean =>
        purposesOf(input).some((purpose) => purpose === "one-time-code" || purpose.startsWith("cc-"));
    const isFocused = (input: HTMLInputElement): boolean =>
        (input.getRootNode() as Document | ShadowRoot).activeElement === input;
    const hintsOf = (input: HTMLInputElement): string =>
        [input.name, input.id, input.placeholder, input.getAttribute("aria-label")].join(" ");
    const isNamedUsername = (input: HTMLInputElement): boolean =>
        isFor(input, "username") || USERNAME_HINT.test(hintsOf(input));
    const looksLikeUsername = (input: HTMLInputElement): boolean =>
        !UNRELATED_HINT.test(hintsOf(input))
        && (isNamedUsername(input) || isFor(input, "email") || input.type === "email" || EMAIL_HINT.test(hintsOf(input)));

    const inputs = inputsOf(document).filter((input) => isUsable(input) && !isCodeOrCard(input));
    const texts = inputs.filter(({ type }) => type === "text" || type === "email" || type === "tel");
    const passwords = inputs.filter((input) => input.type === "password" && !isFor(input, "new-password"));

    function findPassword(): HTMLInputElement | undefined {
        const focusedForm = inputs.find(isFocused)?.form;
        const isAlone = (input: HTMLInputElement): boolean =>
            inputs.filter(({ type, form }) => type === "password" && form === input.form).length === 1;
        return passwords.find(({ form }) => form !== null && form === focusedForm)
            ?? passwords.find((input) => isFor(input, "current-password"))
            ?? passwords.find(isAlone) // deux mots de passe : plutôt une inscription
            ?? passwords[0];
    }

    function findUsername(passwordInput: HTMLInputElement | undefined): HTMLInputElement | undefined {
        if (!passwordInput) {
            // Connexion en deux étapes : l'identifiant est demandé seul.
            const candidates = texts.filter(looksLikeUsername);
            return candidates.find(isFocused)
                ?? candidates.find((input) => isFor(input, "username"))
                ?? candidates.find(isNamedUsername) // avant un simple email, peut-être une lettre d'information
                ?? candidates[0];
        }
        const { form } = passwordInput;
        const before = texts.filter((input) => input.form === form && inputs.indexOf(input) < inputs.indexOf(passwordInput));
        return before.findLast((input) => isFor(input, "username"))
            ?? before.findLast(looksLikeUsername)
            // Sans formulaire, le champ voisin peut n'avoir aucun rapport.
            ?? (form ? before.at(-1) : undefined);
    }

    function write(input: HTMLInputElement | undefined, value: string): boolean {
        if (!input || !value) return false;
        input.focus();
        input.value = value;
        // Ce qu'émet une saisie : React, Vue et les autres n'écoutent que cela.
        input.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertReplacementText" }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return input.value !== "";
    }

    const passwordInput = findPassword();
    const usernameFilled = write(findUsername(passwordInput), username);
    const passwordFilled = write(passwordInput, password);
    return usernameFilled || passwordFilled;
}
