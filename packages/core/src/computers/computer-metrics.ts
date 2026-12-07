/** Human-readable byte size for RAM and disk readouts (binary GiB/MiB units). */
export function formatByteSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "-";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}

/** Compact elapsed time since an ISO timestamp, such as "14m", "2h 15m", or "5d 3h". */
export function formatDurationSince(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "-";
  const started = new Date(iso).getTime();
  if (Number.isNaN(started)) return "-";
  const minutes = Math.max(0, Math.floor((nowMs - started) / 60_000));
  if (minutes < 1) return "< 1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  if (hours < 24) return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function formatCpuPercent(cpuPercent: number | null | undefined): string {
  if (cpuPercent === null || cpuPercent === undefined || !Number.isFinite(cpuPercent)) return "-";
  return `${cpuPercent.toFixed(1)}%`;
}

export function formatMemoryUsage(
  usedBytes: number | null | undefined,
  limitBytes: number | null | undefined,
): string {
  if (usedBytes === null || usedBytes === undefined) return "-";
  const used = formatByteSize(usedBytes);
  if (limitBytes === null || limitBytes === undefined || limitBytes <= 0) return used;
  return `${used} / ${formatByteSize(limitBytes)}`;
}

export function formatDiskUsage(
  usedBytes: number | null | undefined,
  freeBytes: number | null | undefined,
): string {
  if (usedBytes === null || usedBytes === undefined) return "-";
  const used = formatByteSize(usedBytes);
  if (freeBytes === null || freeBytes === undefined) return used;
  return `${used} / ${formatByteSize(usedBytes + freeBytes)}`;
}
