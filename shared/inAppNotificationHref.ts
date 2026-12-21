/** Deep links for in-app notification rows (owner / athlete panels). */
export function inAppNotificationHref(
  type: string,
  metadata: Record<string, unknown> | null | undefined,
): string | null {
  if (metadata && typeof metadata.href === 'string' && metadata.href.startsWith('/')) {
    return metadata.href
  }
  if (type === 'DISCOUNT_APPLICATION') return '/owner/discounts?tab=requests'
  if (type === 'DISCOUNT_REJECTED') return '/athlete/profile'
  if (type === 'CHAT_MESSAGE' && metadata && typeof metadata.conversationId === 'string') {
    const role = metadata.panelRole
    if (role === 'COACH') return `/coach/chats/${metadata.conversationId}`
    if (role === 'CLUB_ADMIN') return `/owner/chats/${metadata.conversationId}`
    return `/athlete/chats/${metadata.conversationId}`
  }
  return null
}