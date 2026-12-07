import { holdsUserControl, toComputerRef } from "@rakazo/adapters";
import type { ManagedBotComputer } from "@rakazo/contracts";
import { ACTIVE_RUN_STATUSES } from "@rakazo/core";
import type { Actor } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { RouterContext } from "../routes/context.js";
import { computerContext } from "../routes/shared.js";

function normalizeState(
  state: string,
  maintenanceId: string | null,
): ManagedBotComputer["state"] {
  if (maintenanceId) return "booting";
  if (state === "quarantined") return "error";
  if (state === "suspending") return "running";
  if (
    state === "stopped" ||
    state === "booting" ||
    state === "running" ||
    state === "suspended" ||
    state === "error"
  ) {
    return state;
  }
  return "stopped";
}

function activityRank(item: ManagedBotComputer): number {
  if (item.activity === "takeover") return 0;
  if (item.activity === "agent") return 1;
  if (item.activity === "idle") return 2;
  if (item.state === "booting" || item.state === "error") return 3;
  return 4;
}

/** All bot computers in the active Space, with control state, uptime, disk, and live CPU/RAM. */
export async function listManagedBotComputers(
  deps: RouterContext["deps"],
  actor: Actor,
  signal?: AbortSignal,
): Promise<ManagedBotComputer[]> {
  const now = new Date();
  const rows = await deps.prisma.computer.findMany({
    where: { spaceId: actor.spaceId },
    include: {
      bots: {
        where: { archivedAt: null },
        select: { id: true, name: true, color: true },
        orderBy: { name: "asc" },
      },
      executionLeases: {
        where: { expiresAt: { gt: now } },
        select: { botId: true, runId: true, expiresAt: true },
      },
    },
    orderBy: [{ createdAt: "desc" }],
  });

  const visible = rows.filter((row) => row.bots.length > 0 || row.state === "running");
  if (visible.length === 0) return [];

  const runIds = [
    ...new Set(
      visible.flatMap((row) => row.executionLeases.map((lease) => lease.runId).filter(Boolean)),
    ),
  ];
  const holderUserIds = [
    ...new Set(
      visible
        .filter((row) => row.controlHolder === "user" && row.controlUserId)
        .map((row) => row.controlUserId as string),
    ),
  ];

  const [runs, users] = await Promise.all([
    runIds.length > 0
      ? deps.prisma.run.findMany({
          where: { id: { in: runIds } },
          select: { id: true, status: true },
        })
      : Promise.resolve([]),
    holderUserIds.length > 0
      ? deps.prisma.user.findMany({
          where: { id: { in: holderUserIds } },
          select: { id: true, name: true, email: true },
        })
      : Promise.resolve([]),
  ]);

  const runStatusById = new Map(runs.map((run) => [run.id, run.status]));
  const userNameById = new Map(
    users.map((user) => [user.id, user.name?.trim() || user.email || null]),
  );

  const items = await Promise.all(
    visible.map(async (row): Promise<ManagedBotComputer> => {
      const state = normalizeState(row.state, row.maintenanceId);
      const botById = new Map(row.bots.map((bot) => [bot.id, bot]));
      const activeLease = row.executionLeases.find((lease) => {
        const status = runStatusById.get(lease.runId);
        if (!status) return true;
        return status !== "waiting_takeover" && (ACTIVE_RUN_STATUSES as readonly string[]).includes(status);
      });
      const leaseValid = Boolean(
        row.controlHolder === "user" &&
          (!row.controlLeaseExpiresAt || row.controlLeaseExpiresAt.getTime() > now.getTime()),
      );
      const activity: ManagedBotComputer["activity"] =
        state !== "running"
          ? "stopped"
          : leaseValid
            ? "takeover"
            : activeLease
              ? "agent"
              : "idle";

      const activeBotName =
        activity === "agent" && activeLease
          ? (botById.get(activeLease.botId)?.name ?? null)
          : null;
      const controlHolderName =
        activity === "takeover" && row.controlUserId
          ? (userNameById.get(row.controlUserId) ?? null)
          : null;
      const heldByCaller =
        activity === "takeover" && holdsUserControl(row, actor.userId);
      const actionBotId =
        (row.controlBotId && botById.has(row.controlBotId) ? row.controlBotId : null) ??
        activeLease?.botId ??
        row.bots[0]?.id ??
        null;

      const stats =
        state === "running" && row.providerRef && deps.sandbox.stats
          ? await bestEffort(
              "managed-computers.stats",
              deps.sandbox.stats(toComputerRef(row), {
                ...computerContext(actor, actionBotId ?? row.id, "stats"),
                signal,
              }),
            )
          : null;

      return {
        id: row.id,
        scope: row.scope === "dedicated" ? "dedicated" : "team",
        state,
        bots: row.bots.map((bot) => ({ id: bot.id, name: bot.name, color: bot.color })),
        activity,
        activeBotName,
        controlHolderName,
        controlLeaseExpiresAt:
          activity === "takeover" && row.controlLeaseExpiresAt
            ? row.controlLeaseExpiresAt.toISOString()
            : null,
        heldByCaller,
        actionBotId,
        createdAt: row.createdAt.toISOString(),
        runningSince:
          state === "running" && row.runningSince ? row.runningSince.toISOString() : null,
        cpuPercent: stats?.cpuPercent ?? null,
        memoryUsedBytes: stats?.memoryUsedBytes ?? null,
        memoryLimitBytes: stats?.memoryLimitBytes ?? null,
        diskUsedBytes: row.diskUsedBytes !== null ? Number(row.diskUsedBytes) : null,
        diskFreeBytes: row.diskFreeBytes !== null ? Number(row.diskFreeBytes) : null,
      };
    }),
  );

  return items.sort(
    (a, b) =>
      activityRank(a) - activityRank(b) ||
      (b.runningSince ?? b.createdAt).localeCompare(a.runningSince ?? a.createdAt),
  );
}
