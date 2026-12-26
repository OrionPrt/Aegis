/**
 * ╔═══════════════════════════════════════════════════════╗
 * ║         AEGIS - Route /vault                          ║
 * ║         src/server/routes/vault.ts                    ║
 * ╚═══════════════════════════════════════════════════════╝
 *
 * Le serveur ne voit que du ciphertext - jamais de données en clair.
 *
 * GET  /api/vault  → retourne { ciphertext, iv } du vault
 * PUT  /api/vault  → remplace le vault chiffré
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import bcrypt from "bcryptjs";
import { VAULT_CONFLICT_MESSAGE, VaultVersionSchema } from "../lib/vault-version.js";
import { z } from "zod";
import { MAX_VAULT_CIPHERTEXT_LENGTH, VAULT_BODY_LIMIT } from "../lib/limits.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireAuthOrExtension } from "./auth.js";
import { clearAttempts, recordFailedAttempt, reserveAttempt, sendLocked } from "../lib/lockout.js";

// ─────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────

interface JwtPayload {
    sub: string;   // userId
    email: string;
}

// ─────────────────────────────────────────────────────────
// SCHÉMAS ZOD
// ─────────────────────────────────────────────────────────

const VaultPayloadSchema = z.object({
    // ciphertext : vault chiffré AES-256-GCM encodé en Base64
    ciphertext: z
        .string()
        .min(1)
        .max(MAX_VAULT_CIPHERTEXT_LENGTH) // voir lib/limits.ts
        .regex(/^[A-Za-z0-9+/=]+$/, "ciphertext must be base64"),

    // iv : vecteur d'initialisation AES-GCM (12 bytes → 16 chars base64)
    iv: z
        .string()
        .length(16)
        .regex(/^[A-Za-z0-9+/=]+$/, "iv must be base64"),

    // Version du coffre dont part le client (renvoyée par GET /api/vault)
    baseVersion: VaultVersionSchema,
});

const DeleteAccountSchema = z.object({
    authKeyHex: z.string().length(64).regex(/^[0-9a-f]+$/),
});

// ─────────────────────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────────────────────

export async function vaultRoutes(app: FastifyInstance) {

    // ── GET /api/vault ──────────────────────────────────────
    // Retourne le vault chiffré de l'utilisateur authentifié.

    app.get(
        "/",
        { preHandler: [requireAuthOrExtension] },
        async (req: FastifyRequest, reply: FastifyReply) => {
            const { sub: userId } = req.user as JwtPayload;

            const user = await prisma.user.findUnique({
                where:  { id: userId },
                select: { vaultData: true, vaultIv: true, vaultVersion: true, updatedAt: true },
            });

            if (!user) {
                return reply.status(404).send({ message: "Utilisateur introuvable." });
            }

            // Vault vide - premier accès après inscription
            if (!user.vaultData || !user.vaultIv) {
                return reply.status(200).send({ vault: null, version: user.vaultVersion });
            }

            return reply.send({
                vault: {
                    ciphertext: user.vaultData,
                    iv:         user.vaultIv,
                },
                version:   user.vaultVersion,
                updatedAt: user.updatedAt.getTime(),
            });
        }
    );

    // ── PUT /api/vault ──────────────────────────────────────
    // Remplace intégralement le vault chiffré.
    // Le serveur ne valide que la structure - jamais le contenu.

    app.put(
        "/",
        { bodyLimit: VAULT_BODY_LIMIT, preHandler: [requireAuth] },
        async (req: FastifyRequest, reply: FastifyReply) => {
            const { sub: userId } = req.user as JwtPayload;

            const parsed = VaultPayloadSchema.safeParse(req.body);
            if (!parsed.success) {
                return reply.status(400).send({
                    message: "Payload invalide.",
                    errors:  parsed.error.flatten(),
                });
            }

            const { ciphertext, iv, baseVersion } = parsed.data;

            // Écriture conditionnelle atomique : elle ne passe que si personne
            // n'a sauvegardé depuis la version dont part le client.
            const { count } = await prisma.user.updateMany({
                where: { id: userId, vaultVersion: baseVersion },
                data:  {
                    vaultData:    ciphertext,
                    vaultIv:      iv,
                    vaultVersion: { increment: 1 },
                },
            });

            if (count === 0) {
                const current = await prisma.user.findUnique({
                    where:  { id: userId },
                    select: { vaultVersion: true },
                });
                if (!current) {
                    return reply.status(404).send({ message: "Utilisateur introuvable." });
                }
                return reply.status(409).send({ message: VAULT_CONFLICT_MESSAGE, version: current.vaultVersion });
            }

            return reply.status(200).send({ message: "Vault sauvegardé.", version: baseVersion + 1 });
        }
    );

    // ── DELETE /api/vault ───────────────────────────────────
    // Supprime définitivement le vault et le compte utilisateur.
    // Action irréversible - zero-knowledge oblige, impossible de récupérer.
    // Exige une re-preuve du mot de passe maître (authKeyHex), au même titre
    // que /change-password : un JWT volé (15 min de durée de vie) ne doit
    // jamais suffire à lui seul pour une action aussi destructrice.

    app.delete(
        "/",
        { preHandler: [requireAuth] },
        async (req: FastifyRequest, reply: FastifyReply) => {
            const { sub: userId } = req.user as JwtPayload;

            const parsed = DeleteAccountSchema.safeParse(req.body);
            if (!parsed.success) {
                return reply.status(400).send({ message: "Données invalides." });
            }
            const { authKeyHex } = parsed.data;

            const user = await prisma.user.findUnique({ where: { id: userId } });
            if (!user) {
                return reply.status(404).send({ message: "Utilisateur introuvable." });
            }

            const retryAfter = await reserveAttempt(user.email);
            if (retryAfter !== null) return sendLocked(reply, retryAfter);

            const isValid = await bcrypt.compare(authKeyHex, user.authKeyHash);
            if (!isValid) {
                await recordFailedAttempt(user.email, req, { userId, action: "ACCOUNT_DELETE_FAILED" });
                return reply.status(401).send({ message: "Mot de passe incorrect." });
            }

            // Pas de logAudit("ACCOUNT_DELETED", ...) ici : AuditLog a
            // onDelete: Cascade sur User, l'entrée serait supprimée dans le
            // même instant que le compte - elle n'apporterait aucune trace.
            await prisma.user.delete({ where: { id: userId } });
            await clearAttempts(user.email);

            // Suppression du cookie de refresh token
            reply.clearCookie("aegis_rt", {
                httpOnly: true,
                secure:   process.env.NODE_ENV === "production",
                sameSite: "strict",
                path:     "/api/auth",
            });

            return reply.send({ message: "Compte et vault supprimés définitivement." });
        }
    );
}
