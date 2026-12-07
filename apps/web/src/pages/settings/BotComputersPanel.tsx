import { Trans, useLingui } from "@lingui/react/macro";
import type { ManagedBotComputer } from "@rakazo/contracts";
import {
  formatCpuPercent,
  formatDiskUsage,
  formatDurationSince,
  formatMemoryUsage,
} from "@rakazo/core";
import { Button, Spinner } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Notice } from "../../components/Notice";
import { useSpaceQueries } from "../../lib/query/query";

function stateDotClass(item: ManagedBotComputer): string {
  if (item.state === "running") {
    if (item.activity === "takeover") return "bg-warning";
    return "bg-success";
  }
  if (item.state === "error") return "bg-destructive";
  return "bg-muted-foreground/40";
}

function activityLabel(item: ManagedBotComputer, t: ReturnType<typeof useLingui>["t"]): string {
  if (item.state === "booting") return t`Starting`;
  if (item.state === "error") return t`Error`;
  if (item.state !== "running") return t`Stopped`;
  if (item.activity === "takeover") {
    return item.controlHolderName ? t`Taken over by ${item.controlHolderName}` : t`Taken over`;
  }
  if (item.activity === "agent") {
    return item.activeBotName ? t`Agent working: ${item.activeBotName}` : t`Agent working`;
  }
  return t`Idle`;
}

/** Live overview of bot sandbox computers in the current Space. Read-only: what is running, who uses it, and what it costs. */
export function BotComputersPanel() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const managedQuery = queries.computer.managed.queryOptions();
  const list = useQuery(managedQuery);

  const items = list.data ?? [];
  const runningCount = items.filter((item) => item.state === "running").length;

  return (
    <div data-testid="bot-computers-panel" className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-body-sm text-muted-foreground">
          {items.length > 0
            ? t`${runningCount} running of ${items.length}`
            : t`No bot computers in this Space yet.`}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={list.isFetching}
          onClick={() => void list.refetch()}
        >
          <RefreshCw
            className={`size-3.5 ${list.isFetching ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <Trans>Refresh</Trans>
        </Button>
      </div>

      {list.isLoading ? (
        <div className="flex justify-center py-8">
          <Spinner aria-label={t`Loading…`} />
        </div>
      ) : list.isError ? (
        <Notice tone="error">
          <Trans>Could not load bot computers.</Trans>{" "}
          <Button variant="link" size="xs" onClick={() => void list.refetch()}>
            <Trans>Try again</Trans>
          </Button>
        </Notice>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const scopeText = item.scope === "team" ? t`Team` : t`Private`;
            const statusText = activityLabel(item, t);
            return (
              <div
                key={item.id}
                data-testid={`managed-computer-${item.id}`}
                className="rounded-xl border border-border bg-card p-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-block size-2 shrink-0 rounded-full ${stateDotClass(item)}`}
                      aria-hidden="true"
                    />
                    <span className="rounded-md bg-muted px-2 py-0.5 text-label font-medium text-foreground">
                      {scopeText}
                    </span>
                    <span className="text-body-sm font-medium text-foreground">{statusText}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {item.bots.length > 0 ? (
                      item.bots.map((bot) => (
                        <span
                          key={bot.id}
                          className="rounded-full bg-muted px-2.5 py-0.5 text-label text-foreground"
                          style={bot.color ? { color: bot.color } : undefined}
                        >
                          {bot.name}
                        </span>
                      ))
                    ) : (
                      <span className="text-label text-muted-foreground">
                        <Trans>No bots assigned</Trans>
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3 text-label sm:grid-cols-5">
                  <div>
                    <div className="text-muted-foreground">
                      <Trans>Uptime</Trans>
                    </div>
                    <div className="font-medium tabular-nums text-foreground">
                      {item.runningSince ? formatDurationSince(item.runningSince) : "-"}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">
                      <Trans>Age</Trans>
                    </div>
                    <div className="font-medium tabular-nums text-foreground">
                      {formatDurationSince(item.createdAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">CPU</div>
                    <div className="font-medium tabular-nums text-foreground">
                      {formatCpuPercent(item.cpuPercent)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">RAM</div>
                    <div className="font-medium tabular-nums text-foreground">
                      {formatMemoryUsage(item.memoryUsedBytes, item.memoryLimitBytes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Disk</div>
                    <div className="font-medium tabular-nums text-foreground">
                      {formatDiskUsage(item.diskUsedBytes, item.diskFreeBytes)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
