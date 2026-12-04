export type NotificationMarkPatch = (id: string) => Promise<void>

export type MarkAllNotificationsResult =
  | { ok: true; markedCount: number }
  | { ok: false; markedCount: number; total: number; partial: boolean; error: unknown }

/** Sequential mark-read; stops on first failure and reports partial progress when applicable. */
export async function markAllNotificationsSequential(
  ids: string[],
  patch: NotificationMarkPatch,
): Promise<MarkAllNotificationsResult> {
  let markedCount = 0
  for (const id of ids) {
    try {
      await patch(id)
      markedCount += 1
    } catch (error) {
      return {
        ok: false,
        markedCount,
        total: ids.length,
        partial: markedCount > 0,
        error,
      }
    }
  }
  return { ok: true, markedCount }
}