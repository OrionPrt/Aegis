import { announceStatus, forgetSession, listen, loadAccount, saveAccount } from "../shared/messages";
import { createApiClient } from "./api-client";
import { copySecret } from "./clipboard";
import { createVaultSession } from "./vault-session";

/** Chrome ralentit les minuteurs d'une page masquée ; l'heure réelle fait foi. */
const IDLE_CHECK_INTERVAL_MS = 15_000;

const session = createVaultSession({
    api:      createApiClient(__AEGIS_ORIGIN__),
    store:    { load: loadAccount, save: saveAccount, forgetSession },
    now:      Date.now,
    onChange: announceStatus,
});

setInterval(session.lockIfIdle, IDLE_CHECK_INTERVAL_MS);

listen("offscreen", async (request) => {
    switch (request.type) {
        case "status": return session.status();
        case "sync":   return session.sync();
        case "copy":   return copySecret(await session.read(request.loginId, request.field));
        case "credentials": return session.credentials(request.loginId, request.pageUrl);
        case "unlock": return session.unlock(request.email, request.password);
        case "lock":   return session.lock();
    }
});
