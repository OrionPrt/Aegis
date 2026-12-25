export const UNEXPECTED_ERROR_MESSAGE = "Une erreur inattendue est survenue.";

/** Erreur dont le message est destiné à l'utilisateur. */
export class UserFacingError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = "UserFacingError";
    }
}

/** Refus du serveur. */
export class ApiError extends UserFacingError {
    readonly status: number;
    constructor(message: string, status: number) {
        super(message);
        this.name = "ApiError";
        this.status = status;
    }
}

/** Texte à afficher ; le détail d'une erreur imprévue va dans la console. */
export function reportError(err: unknown): string {
    if (err instanceof UserFacingError) return err.message;
    console.error("[aegis]", err);
    return UNEXPECTED_ERROR_MESSAGE;
}
