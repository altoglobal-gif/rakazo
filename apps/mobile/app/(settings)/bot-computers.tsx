import { useLingui } from "@lingui/react/macro";
import type { ManagedBotComputer } from "@rakazo/contracts";
import {
  formatCpuPercent,
  formatDiskUsage,
  formatDurationSince,
  formatMemoryUsage,
} from "@rakazo/core";
import { typeScale } from "@rakazo/ui-tokens";
import { useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { NativeActionButton } from "../../components/native/native-action-button";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { errorText } from "../../lib/api/user-error";
import { mobileTokens } from "../../lib/appearance/appearance";
import { useSideInsets } from "../../lib/layout/side-insets";
import { useScreenHeader } from "../../lib/navigation/screen-header";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";

function stateColor(item: ManagedBotComputer): string {
  const tokens = mobileTokens();
  if (item.state === "running")
    return item.activity === "takeover" ? tokens.warning : tokens.success;
  if (item.state === "error") return tokens.destructive;
  return tokens.mutedForeground;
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

/** Read-only overview of the bot computers in the active Space: mode, who uses them, uptime, load. */
export default function BotComputersSettings() {
  const { t } = useLingui();
  const sideInsets = useSideInsets();
  const styles = useStyles();
  const listRead = rpcQuery("computer/managed", undefined);
  const list = useScreenQuery(listRead);
  const [refreshing, setRefreshing] = useState(false);
  useScreenHeader({ title: t`Bot computers` });

  const items = list.data ?? [];
  const runningCount = items.filter((item) => item.state === "running").length;
  const loadError = list.error ? errorText(list.error, t`Could not load bot computers.`) : null;

  async function refresh() {
    setRefreshing(true);
    await list.refetch();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={[styles.screen, sideInsets]} edges={["bottom"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        <Text style={styles.summary}>
          {items.length > 0
            ? t`${runningCount} running of ${items.length}`
            : t`No bot computers in this Space yet.`}
        </Text>

        {loadError ? <Text style={styles.error}>{loadError}</Text> : null}

        {list.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={mobileTokens().mutedForeground} />
          </View>
        ) : loadError ? (
          <NativeActionButton
            label={t`Try again`}
            prominence="secondary"
            onPress={() => void list.refetch()}
          />
        ) : (
          items.map((item) => (
            <SettingsGroup key={item.id} label={item.scope === "dedicated" ? t`Private` : t`Team`}>
              <SettingsRow
                title={activityLabel(item, t)}
                detail={
                  item.bots.length > 0
                    ? item.bots.map((bot) => bot.name).join(", ")
                    : t`No bots assigned`
                }
                trailing={<View style={[styles.dot, { backgroundColor: stateColor(item) }]} />}
              />
              <SettingsRow
                title={t`Uptime`}
                value={item.runningSince ? formatDurationSince(item.runningSince) : "-"}
              />
              <SettingsRow title={t`Age`} value={formatDurationSince(item.createdAt)} />
              <SettingsRow title={t`CPU`} value={formatCpuPercent(item.cpuPercent)} />
              <SettingsRow
                title={t`RAM`}
                value={formatMemoryUsage(item.memoryUsedBytes, item.memoryLimitBytes)}
              />
              <SettingsRow
                title={t`Disk`}
                value={formatDiskUsage(item.diskUsedBytes, item.diskFreeBytes)}
              />
            </SettingsGroup>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function useStyles() {
  const tokens = mobileTokens();
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.background },
    content: { paddingHorizontal: 16, paddingVertical: 16, gap: 16 },
    summary: { color: tokens.mutedForeground, ...typeScale.body },
    error: { color: tokens.destructive, ...typeScale.body },
    center: { alignItems: "center", justifyContent: "center", paddingVertical: 32 },
    dot: { width: 10, height: 10, borderRadius: 5 },
  });
}
