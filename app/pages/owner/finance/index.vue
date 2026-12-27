<script setup lang="ts">
import { hasOwnerPermission, parsePermissions } from '#shared/ownerPermissions.ts'
import { financeSheetXml, saveFinanceSheet } from '#shared/financeSpreadsheet.ts'
import { financeLedgerStatusKind, financeLedgerStatusToken } from '#shared/financeLedgerStatus.ts'
import { financePaymentBucket, financeRowTypeOf, isBlockedFinanceTx, selectFinanceTransactions, type FinanceBookingKindFilter, type FinanceLegendFilter, type FinancePackageSeatKindFilter, type FinancePaymentFilter, type FinanceRowType, type FinanceTxSortDir, type FinanceTxSortKey, type OwnerFinanceTxFilterState } from '#shared/financeTransactions.ts'
import { ownerLedgerHasPastRate, ownerLedgerRowFee, ownerSettlementCommissionPct } from '#shared/ownerSettlementCommissionPct.ts'
import { ownerWithdrawAmountIssue } from '#shared/ownerWithdrawAmount.ts'

/** Canva finance — black income hero + method bar + txn sheet. */
definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

type OwnerFinanceTransaction = {
  id: string
  guestName: string
  guestMobile?: string | null
  paymentMethod?: string | null
  paymentStatus: string
  amount: number
  /** Non-income list value (sessionPrice / slot price) — never sum as collected. */
  sessionValue?: number | null
  bookingStatus: string
  displayStatus?: string | null
  comments?: string | null
  isRecurring?: boolean | null
  coveredByBookingId?: string | null
  seasonSessionCount?: number | null
  kind?: string
  bookingKind?: 'normal' | 'package' | 'coach' | string
  packageSeatKind?: 'OPEN' | 'STUDENT' | string | null
  sessionType?: 'free' | 'coach' | string
  coachName?: string | null
  reservationLabel: string
  reservedAt: string
  paidAt?: string | null
  unpaid?: boolean
  discountCode?: string | null
  discountPercent?: number | null
  discountAmount?: number | null
  subtotalBeforeDiscount?: number | null
  complimentary?: boolean
}

type OwnerFinanceStats = {
  revenue?: number
  unpaidAmount?: number | null
  bookingsToday?: number
  noShowsToday?: number | null
}

type OwnerFinancePaymentBreakdown = {
  PAID_CASH?: number
  PAID_IPG?: number
  UNPAID?: number
  CASH?: number
  IPG?: number
  NOT_PAID?: number
}

type DeskCashReturnOwed = {
  paymentId: string
  amount: number
  guestName: string
  guestMobile?: string | null
  date?: string | null
  startTime?: string | null
  courtName?: string | null
}

type OwnerFinanceRevenueBreakdown = {
  cash?: number
  online?: number
  onlineNet?: number
  keptOnCancel?: number
  coachFees?: number
}

type OwnerFinanceCashBook = {
  inTill?: number
  returnsOwed?: number
  returnsOwedCount?: number
  returnsReturned?: number
  returnsReturnedCount?: number
}

type OwnerFinanceBooks = {
  cash?: OwnerFinanceCashBook
  online?: { collectedOpen?: number }
}

type OwnerFinanceResponse = {
  revenueBreakdown?: OwnerFinanceRevenueBreakdown
  books?: OwnerFinanceBooks
  stats?: OwnerFinanceStats
  paymentBreakdown?: OwnerFinancePaymentBreakdown
  transactions?: OwnerFinanceTransaction[]
  deskCashReturnsOwed?: DeskCashReturnOwed[]
}

type OwnerSettlementWithdraw = {
  id: string
  amount: number
}

type OwnerSettlementLedgerEntry = {
  id: string
  ownerNet: number
  gross?: number
  commission?: number
  commissionBps?: number
  classDate?: string | null
  clawedBackAt?: string | Date | null
}

type ShebaRequestPayload = {
  id: string
  proposedSheba: string | null
  previousSheba: string | null
  status: string
  adminNote?: string | null
}

type OwnerWalletParts = {
  balance?: number
  withdrawable?: number
  pendingRelease?: number
  inPayout?: number
  debt?: number
}

type OwnerWalletStatementRow = {
  id: string
  type: string
  signedAmount: number
  balanceAfter: number
  note?: string | null
  createdAt: string | Date
  paymentId?: string | null
  bookingId?: string | null
}

type OwnerPendingRelease = {
  releaseDate: string
  amount: number
}

type OwnerSettlementResponse = {
  sheba?: string | null
  shebaUiStatus?: 'none' | 'pending' | 'rejected' | 'active'
  pendingShebaRequest?: ShebaRequestPayload | null
  lastShebaRejection?: { adminNote?: string | null; reviewedAt?: string | null } | null
  commissionBps?: number
  balance?: number
  lockedBalance?: number
  withdrawableBalance?: number
  pendingClassBalance?: number
  wallet?: OwnerWalletParts
  pendingReleases?: OwnerPendingRelease[]
  statement?: OwnerWalletStatementRow[]
  pendingWithdraws?: OwnerSettlementWithdraw[]
  ledger?: OwnerSettlementLedgerEntry[]
}

const { t } = useI18n()
const localePath = useLocalePath()
const { user, fetch: fetchAuth } = useAuth()
const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })
/** Default free-play only — coach lesson fees are not club till/IPG income. */
const sessionFilter = ref<'all' | 'free' | 'coach'>('free')
const bookingKind = ref<FinanceBookingKindFilter>('all')
const packageSeatKind = ref<FinancePackageSeatKindFilter>('all')
const paymentFilter = ref<FinancePaymentFilter>('all')
/** Dual-rail accounting tab — drives paymentFilter for cash vs online books. */
const bookRail = ref<'all' | 'cash' | 'online'>('all')
const ownerTab = ref<'overview' | 'tx' | 'payout' | 'reports'>('overview')
const legendFilter = ref<FinanceLegendFilter>('all')
const guestQuery = ref('')
const discountQuery = ref('')
const reservedFrom = ref('')
const reservedTo = ref('')
const paidFrom = ref('')
const paidTo = ref('')
const sortKey = ref<FinanceTxSortKey>('reservedAt')
const sortDir = ref<FinanceTxSortDir>('desc')
const financeTxFilterDefaults: OwnerFinanceTxFilterState = {
  session: 'free',
  bookingKind: 'all',
  packageSeatKind: 'all',
  payment: 'all',
  legend: 'all',
  guest: '',
  discountCode: '',
  reservedFrom: '',
  reservedTo: '',
  paidFrom: '',
  paidTo: '',
  sortKey: 'reservedAt',
  sortDir: 'desc',
}

function onFinanceTxFiltersCleared() {
  bookRail.value = 'all'
}
const financeQuery = computed(() => {
  const q: Record<string, string | number> = { txLimit: 1000 }
  if (reservedFrom.value) q.txFrom = reservedFrom.value
  if (reservedTo.value) q.txTo = reservedTo.value
  if (legendFilter.value === 'free') q.legend = legendFilter.value
  return q
})
const { data, pending, error, refresh } = await useAuthedFetch<OwnerFinanceResponse>('/api/owner/finance', {
  query: financeQuery,
})
const { data: settlement, pending: settlementPending, refresh: refreshSettlement } = await useAuthedFetch<OwnerSettlementResponse>('/api/owner/settlement', {
  immediate: false,
  watch: false,
})
const { formatCurrency, formatNumber, formatDate, formatPhone, formatTimeLabel } = useFormatters()
const { pilotNoCoach } = usePilotFlags()
const { fetchErrorMessage } = useFetchError()

onMounted(() => { fetchAuth() })

const selectedTx = ref<OwnerFinanceTransaction | null>(null)
const shebaInput = ref('')
const withdrawAmount = ref<number | null>(null)
const payoutBusy = ref(false)
const payoutError = ref('')
const payoutSuccess = ref('')
const transferCoachId = ref('')
const transferAmount = ref<number | null>(null)
const transferNote = ref('')
const transferBusy = ref(false)
const transferFlash = ref('')
const cashAckBusyId = ref<string | null>(null)
const cashAckError = ref('')
const { data: transferCoaches, refresh: refreshTransferCoaches } = await useAuthedFetch<Array<{ id: string; nameFa?: string; nameEn?: string }>>(
  '/api/owner/transfer-coaches',
  { immediate: false, watch: false },
)

const deskCashReturnsOwed = computed(() => data.value?.deskCashReturnsOwed || [])
const cashBook = computed(() => data.value?.books?.cash || null)

watch(bookRail, (rail) => {
  if (rail === 'cash') paymentFilter.value = 'cash'
  else if (rail === 'online') paymentFilter.value = 'ipg'
  else if (paymentFilter.value === 'cash' || paymentFilter.value === 'ipg') paymentFilter.value = 'all'
})

async function ackDeskCashReturn(paymentId: string) {
  if (cashAckBusyId.value) return
  cashAckBusyId.value = paymentId
  cashAckError.value = ''
  try {
    await $fetch(`/api/owner/payments/${paymentId}/ack-cash-return`, { method: 'POST' })
    await refresh()
  }
  catch (error: unknown) {
    cashAckError.value = fetchErrorMessage(error, t('common.error'))
  }
  finally {
    cashAckBusyId.value = null
  }
}

const activeMembership = computed(() => {
  const memberships = user.value?.memberships || []
  return memberships.find((item) => item.club?.id === selectedClubId.value) || memberships[0]
})
const permissions = computed(() => parsePermissions(activeMembership.value?.permissionsJson))
const isOwner = computed(() => activeMembership.value?.role === 'OWNER')
const canReports = computed(() => isOwner.value || hasOwnerPermission(permissions.value, 'finance:reports'))
const canTransactions = computed(() => isOwner.value || hasOwnerPermission(permissions.value, 'finance:transactions'))
const canPayouts = computed(() => isOwner.value || hasOwnerPermission(permissions.value, 'finance:payouts'))
/** Avoid false lock before /api/auth/me hydrates memberships. */
const reportsGatePending = computed(() => Boolean(user.value) && !(user.value?.memberships?.length))
/** Before auth/me resolves, do not show payout-notice or zero hero as if the owner lacked access. */
const financeAuthPending = computed(() => !user.value || reportsGatePending.value)
const showReports = computed(() => canReports.value || reportsGatePending.value)
const showTransactions = computed(() => canTransactions.value || reportsGatePending.value)
/** Withdraw / sheba form — payouts permission. Wallet summary loads with reports/view. */
const showPayoutsSection = computed(() => canPayouts.value || reportsGatePending.value)
const showFinancePage = computed(() => !user.value || reportsGatePending.value || isOwner.value || canReports.value || canTransactions.value || canPayouts.value)

useOwnerClubRefresh(() => {
  refresh()
  if (showReports.value) refreshSettlement()
  if (showPayoutsSection.value) refreshTransferCoaches()
})

watch(showReports, (show) => {
  if (show) refreshSettlement()
}, { immediate: true })

watch(showPayoutsSection, (show) => {
  if (show) refreshTransferCoaches()
}, { immediate: true })

watch(settlement, (value) => {
  if (value?.pendingShebaRequest?.proposedSheba) {
    shebaInput.value = value.pendingShebaRequest.proposedSheba
  } else if (value?.pendingShebaRequest?.proposedSheba === null && value.pendingShebaRequest) {
    shebaInput.value = ''
  } else if (value?.sheba) {
    shebaInput.value = value.sheba
  }
}, { immediate: true })

const shebaStatusMessage = computed(() => {
  const status = settlement.value?.shebaUiStatus
  if (status === 'pending') return t('owner.financePage.shebaPendingApproval')
  if (status === 'rejected') {
    const note = settlement.value?.lastShebaRejection?.adminNote
    return note
      ? t('owner.financePage.shebaRejectedWithNote', { note })
      : t('owner.financePage.shebaRejected')
  }
  if (status === 'active') return t('owner.financePage.shebaActive')
  return ''
})

/** Authoritative rate from GET /api/owner/settlement — no client-side resolution. */
const commissionPct = computed(() => ownerSettlementCommissionPct(
  settlement.value?.commissionBps,
  settlementPending.value,
))

/** Past rows may carry the rate that applied at payment time (e.g. the old 10% default). */
const ledgerHasPastRate = computed(() => ownerLedgerHasPastRate(
  settlement.value?.ledger,
  settlement.value?.commissionBps,
))

async function submitInternalTransfer() {
  if (!transferCoachId.value || !transferAmount.value) return
  transferBusy.value = true
  transferFlash.value = ''
  try {
    await $fetch('/api/owner/transfers', {
      method: 'POST',
      body: {
        coachId: transferCoachId.value,
        amount: Number(transferAmount.value),
        note: transferNote.value || undefined,
        direction: 'club_to_coach',
      },
    })
    transferFlash.value = t('owner.internalTransferSuccess')
    transferAmount.value = null
    transferNote.value = ''
    await refreshSettlement()
  }
  catch (err: unknown) {
    transferFlash.value = fetchErrorMessage(err, t('owner.internalTransferFailed'))
  }
  finally {
    transferBusy.value = false
  }
}

async function saveSheba() {
  payoutBusy.value = true
  payoutError.value = ''
  payoutSuccess.value = ''
  try {
    await $fetch('/api/owner/sheba', {
      method: 'PATCH',
      body: { sheba: shebaInput.value.trim() || null },
    })
    payoutSuccess.value = t('owner.financePage.shebaSubmittedForApproval')
    await refreshSettlement()
  } catch (error: unknown) {
    payoutError.value = fetchErrorMessage(error, t('owner.financePage.shebaInvalid'))
  } finally {
    payoutBusy.value = false
  }
}

const withdrawableBalanceAmount = computed(() => Number(settlement.value?.withdrawableBalance ?? 0))

const withdrawAmountInlineError = computed(() => {
  const issue = ownerWithdrawAmountIssue(withdrawAmount.value, withdrawableBalanceAmount.value)
  if (issue === 'invalid') return t('owner.financePage.withdrawInvalidAmount')
  if (issue === 'over') return t('owner.financePage.withdrawAmountOverBalance')
  return ''
})

const withdrawSubmitBlocked = computed(() => (
  payoutBusy.value
  || withdrawAmount.value == null
  || Boolean(withdrawAmountInlineError.value)
))

async function submitWithdraw() {
  payoutBusy.value = true
  payoutError.value = ''
  payoutSuccess.value = ''
  try {
    if (!settlement.value?.sheba) {
      payoutError.value = t('owner.financePage.withdrawNeedSheba')
      return
    }
    const amount = Number(withdrawAmount.value ?? 0)
    const withdrawable = withdrawableBalanceAmount.value
    if (!Number.isFinite(amount) || amount <= 0) {
      payoutError.value = t('owner.financePage.withdrawInvalidAmount')
      return
    }
    if (amount > withdrawable) {
      payoutError.value = t('owner.financePage.withdrawAmountOverBalance')
      return
    }
    await $fetch('/api/owner/withdraw', {
      method: 'POST',
      body: { amount, idempotencyKey: crypto.randomUUID() },
    })
    payoutSuccess.value = t('owner.financePage.withdrawSuccess')
    withdrawAmount.value = null
    await refreshSettlement()
  } catch (error: unknown) {
    payoutError.value = fetchErrorMessage(error, t('common.error'))
  } finally {
    payoutBusy.value = false
  }
}

const walletParts = computed(() => {
  const w = settlement.value?.wallet
  if (w) return w
  return {
    balance: Number(settlement.value?.balance || 0),
    withdrawable: Number(settlement.value?.withdrawableBalance || 0),
    pendingRelease: Number(settlement.value?.pendingClassBalance || 0),
    inPayout: (settlement.value?.pendingWithdraws || []).reduce((sum, req) => sum + Number(req.amount || 0), 0),
    debt: Number(settlement.value?.balance || 0) < 0 ? Math.abs(Number(settlement.value?.balance || 0)) : 0,
  }
})
const heroWithdrawable = computed(() => Number(walletParts.value.withdrawable || 0))
const payoutRequestBlocked = computed(() => {
  const debt = Number(walletParts.value.debt || 0) > 0
  return debt || !canPayouts.value || heroWithdrawable.value <= 0
})
function openPayoutTab() {
  if (payoutRequestBlocked.value) return
  ownerTab.value = 'payout'
}
const walletStatement = computed(() => settlement.value?.statement || [])
const pendingReleases = computed(() => settlement.value?.pendingReleases || [])
const lifetimeCollected = computed(() => Number(data.value?.stats?.revenue || 0))

function walletStatementLabel(type: string) {
  const key = `owner.financePage.walletTx.${type}`
  const label = t(key)
  return label === key ? type : label
}

function bookingStatusLabel(status: string) {
  if (!status) return ''
  const key = `booking.status.${status}`
  const label = t(key)
  return label === key ? t(`owner.status.${status}`) : label
}

function paymentStatusLabel(status: string) {
  return t(`booking.paymentStatus.${status}`)
}

function ledgerStatusLabel(tx: OwnerFinanceTransaction) {
  const token = financeLedgerStatusToken(tx)
  if (!token) return ''
  return financeLedgerStatusKind(tx) === 'booking'
    ? bookingStatusLabel(token)
    : paymentStatusLabel(token)
}

function methodBadgeClass(tx: OwnerFinanceTransaction) {
  if (isBlockedFinanceTx(tx)) return ''
  const bucket = financePaymentBucket(tx)
  if (bucket === 'ipg') return 'canva-finance-method-badge-ipg'
  if (bucket === 'cash') return 'canva-finance-method-badge-cash'
  return 'canva-finance-method-badge-unpaid'
}

function methodBadgeLabel(tx: OwnerFinanceTransaction) {
  if (isBlockedFinanceTx(tx)) return '—'
  if (tx.bookingStatus === 'CANCELLED') return bookingStatusLabel('CANCELLED')
  if (tx.paymentStatus === 'FAILED') return paymentStatusLabel('FAILED')
  const bucket = financePaymentBucket(tx)
  if (bucket === 'ipg') return t('owner.financePage.methodCashless')
  if (bucket === 'cash') return t('owner.financePage.methodCash')
  return t('owner.financePage.methodUnpaid')
}

function rowTypeLabel(tx: OwnerFinanceTransaction) {
  const type: FinanceRowType = financeRowTypeOf(tx)
  if (type === 'blocked') return t('owner.financeTable.rowTypeBlocked')
  if (type === 'season') return t('owner.financeTable.rowTypeSeason')
  if (type === 'package') return t('owner.financeTable.bookingKindPackage')
  if (type === 'coach') return t('owner.financeTable.bookingKindCoach')
  return t('owner.financeTable.rowTypeReserved')
}

/** Chips: رزرو امروز / بدهی وصول‌نشده (all open) / عدم حضور امروز — unpaid ≠ collected total. */
const unpaidAmount = computed(() => data.value?.stats?.unpaidAmount)
const hasUnpaidReceivables = computed(() => Number(unpaidAmount.value || 0) > 0)

const summaryChips = computed(() => {
  const unpaidAmt = unpaidAmount.value
  const noShows = data.value?.stats?.noShowsToday
  return [
    {
      key: 'bookings',
      label: t('owner.financeCards.bookingsToday'),
      value: formatNumber(data.value?.stats?.bookingsToday ?? 0),
    },
    {
      key: 'pendingSettlement',
      label: t('owner.financeCards.pendingSettlement'),
      value: unpaidAmt == null ? '—' : formatCurrency(unpaidAmt),
    },
    {
      key: 'noShows',
      label: t('owner.financeCards.noShowsToday'),
      value: noShows == null ? '—' : formatNumber(noShows),
    },
  ]
})

const cashPctRaw = computed(() => Number(data.value?.paymentBreakdown?.PAID_CASH ?? data.value?.paymentBreakdown?.CASH ?? 0))
const ipgPctRaw = computed(() => Number(data.value?.paymentBreakdown?.PAID_IPG ?? data.value?.paymentBreakdown?.IPG ?? 0))
const unpaidPct = computed(() => Number(data.value?.paymentBreakdown?.UNPAID ?? data.value?.paymentBreakdown?.NOT_PAID ?? 0))

/** Canva method bar is cash vs gateway only (paid share). */
const cashPct = computed(() => {
  const sum = cashPctRaw.value + ipgPctRaw.value
  return sum ? Math.round((cashPctRaw.value / sum) * 100) : 0
})
const ipgPct = computed(() => {
  const sum = cashPctRaw.value + ipgPctRaw.value
  return sum ? Math.round((ipgPctRaw.value / sum) * 100) : 0
})

const hasPaidMethodShare = computed(() => cashPctRaw.value + ipgPctRaw.value > 0)

const visibleTransactions = computed(() => selectFinanceTransactions(data.value?.transactions || [], {
  hideCoach: pilotNoCoach.value,
  session: sessionFilter.value,
  bookingKind: bookingKind.value,
  packageSeatKind: packageSeatKind.value,
  payment: paymentFilter.value,
  legend: legendFilter.value,
  guest: guestQuery.value,
  discountCode: discountQuery.value,
  reservedFrom: reservedFrom.value,
  reservedTo: reservedTo.value,
  paidFrom: paidFrom.value,
  paidTo: paidTo.value,
  sortKey: sortKey.value,
  sortDir: sortDir.value,
}))

/** Show ops session value only when it differs from collected income (siblings, sheet totals). */
function showSessionValue(tx: OwnerFinanceTransaction) {
  const value = Number(tx.sessionValue || 0)
  return value > 0 && value !== Number(tx.amount || 0)
}

function seasonSeriesSubline(tx: OwnerFinanceTransaction) {
  const count = Number(tx.seasonSessionCount || 0)
  if (count <= 1) return ''
  return t('owner.seasonSeriesLabel', { count: formatNumber(count) })
}

function downloadExcel() {
  const headers = [
    t('owner.financeTable.reservation'),
    t('owner.financeTable.rowType'),
    t('owner.financeTable.guest'),
    t('owner.guestMobile'),
    t('owner.financeTable.reservedAt'),
    t('owner.financeTable.paidAt'),
    t('owner.financeTable.method'),
    t('owner.financeTable.status'),
    t('owner.financeTable.income'),
    t('owner.financeTable.sessionValue'),
    t('owner.financeTable.discountCode'),
    t('owner.financeTable.discountPercent'),
    t('owner.financeTable.discountAmount'),
    t('owner.financeTable.priceBeforeDiscount'),
  ]
  const rows = visibleTransactions.value.map((tx) => [
    tx.reservationLabel,
    rowTypeLabel(tx),
    tx.guestName || '',
    tx.guestMobile || '',
    `${stampDate(tx.reservedAt)} ${stampTime(tx.reservedAt)}`.trim(),
    tx.paidAt ? `${stampDate(tx.paidAt)} ${stampTime(tx.paidAt)}`.trim() : '',
    isBlockedFinanceTx(tx) ? '' : methodBadgeLabel(tx),
    ledgerStatusLabel(tx),
    tx.amount,
    showSessionValue(tx) ? Number(tx.sessionValue || 0) : '',
    tx.complimentary && !tx.discountCode ? t('owner.financeTable.complimentary') : (tx.discountCode || ''),
    tx.discountPercent || '',
    tx.discountAmount || '',
    tx.subtotalBeforeDiscount || '',
  ])
  saveFinanceSheet('inbox-finance.xls', financeSheetXml(headers, rows))
}

function toggleSort(key: FinanceTxSortKey) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
    return
  }
  sortKey.value = key
  sortDir.value = key === 'guest' || key === 'reservation' || key === 'method' ? 'asc' : 'desc'
}

function ariaSort(key: FinanceTxSortKey) {
  if (sortKey.value !== key) return 'none'
  return sortDir.value === 'asc' ? 'ascending' : 'descending'
}

function stampDate(stamp?: string | null) {
  if (!stamp) return ''
  return formatDate(stamp.slice(0, 10))
}

function stampTime(stamp?: string | null) {
  if (!stamp || stamp.length < 16) return ''
  return formatTimeLabel(stamp.slice(11, 16))
}

function openTx(tx: OwnerFinanceTransaction) {
  selectedTx.value = tx
}

function closeTx() {
  selectedTx.value = null
}

/** Chip and hint stay on this page: filter the ledger to unpaid and scroll to it. */
function showUnpaidList() {
  paymentFilter.value = 'unpaid'
  bookRail.value = 'all'
  ownerTab.value = 'tx'
  nextTick(() => {
    document.getElementById('owner-finance-tx')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}
</script>

<template>
  <div class="venus-page-stack owner-finance-page fin-v4">
    <h1 class="fin-h1">{{ t('owner.financePage.pageTitle') }}</h1>
    <p class="fin-sub">
      <template v-if="activeMembership?.club?.nameFa">{{ activeMembership.club.nameFa }} · </template>
      {{ t('owner.financePage.pageSubtitle') }}
    </p>
    <p v-if="user && !showFinancePage" class="fin-alert fin-alert-gry" role="alert">
      {{ t('owner.financePage.financeLocked') }}
    </p>
    <div v-else class="fin-subnav" role="tablist" :aria-label="t('owner.financePage.pageTitle')">
      <button type="button" role="tab" :aria-selected="ownerTab === 'overview'" @click="ownerTab = 'overview'">{{ t('owner.financePage.tabOverview') }}</button>
      <button v-if="showTransactions" type="button" role="tab" :aria-selected="ownerTab === 'tx'" @click="ownerTab = 'tx'">{{ t('owner.financePage.tabTx') }}</button>
      <button v-if="showPayoutsSection" type="button" role="tab" :aria-selected="ownerTab === 'payout'" @click="ownerTab = 'payout'">{{ t('owner.financePage.tabPayout') }}</button>
      <button v-if="showReports" type="button" role="tab" :aria-selected="ownerTab === 'reports'" @click="ownerTab = 'reports'">{{ t('owner.financePage.tabReports') }}</button>
    </div>
    <p v-if="showFinancePage && !showPayoutsSection && !financeAuthPending" class="fin-note">{{ t('owner.financePage.payoutTabHidden') }}</p>

    <div v-if="showFinancePage && ownerTab === 'overview'" class="fin-grid2">
      <section class="fin-card fin-dark" :aria-labelledby="'owner-online-wallet'">
        <div id="owner-online-wallet" class="fin-lab">{{ t('owner.financePage.walletHeroTitle') }}</div>
        <AppVenusSpinner v-if="financeAuthPending || settlementPending" size="sm" :label="t('common.loading')" />
        <template v-else>
        <div class="fin-big tabular-nums">
          <span :class="{ 'fin-big-zero': heroWithdrawable === 0 }">{{ formatNumber(heroWithdrawable) }}</span>
          <small>{{ t('common.currency') }}</small>
        </div>
        <div>{{ t('owner.financePage.walletWithdrawableNow') }}</div>
        <div v-if="(walletParts.debt || 0) > 0" class="fin-alert fin-alert-red" role="alert">
          {{ t('owner.financePage.walletNegativeNote', { amount: formatCurrency(walletParts.debt || 0) }) }}
        </div>
        <div class="fin-btns">
          <button type="button" class="fin-btn" :disabled="payoutRequestBlocked" @click="openPayoutTab">
            {{ t('owner.financePage.withdrawRequest') }}
          </button>
        </div>
        <p class="fin-note">
          <template v-if="!canPayouts">{{ t('owner.financePage.payoutTabHidden') }}</template>
          <template v-else-if="(walletParts.debt || 0) > 0">{{ t('owner.financePage.walletNegativeNote', { amount: formatCurrency(walletParts.debt || 0) }) }}</template>
          <template v-else>{{ t('owner.financePage.cashoutAfterClassNote') }}</template>
        </p>
        <div class="fin-pair">
          <div>
            <div class="fin-lab">{{ t('owner.financePage.walletPendingRelease') }}</div>
            <div class="v tabular-nums">{{ formatCurrency(walletParts.pendingRelease || 0) }}</div>
          </div>
          <div>
            <div class="fin-lab">{{ t('owner.financePage.walletInPayout') }}</div>
            <div class="v tabular-nums">{{ formatCurrency(walletParts.inPayout || 0) }}</div>
          </div>
        </div>
        <details class="fin-details">
          <summary>{{ t('owner.financePage.walletReleaseSummary') }}</summary>
          <ul v-if="pendingReleases.length" class="fin-list">
            <li v-for="row in pendingReleases" :key="row.releaseDate" class="tabular-nums">
              {{ t('owner.financePage.walletReleaseRow', { amount: formatCurrency(row.amount), date: formatDate(row.releaseDate) }) }}
            </li>
          </ul>
          <p v-else class="fin-note">{{ t('owner.financePage.emptyReleases') }}</p>
          <div class="fin-row fin-row-on-dark">
            <span>{{ t('owner.financePage.walletTotalBalance') }}</span>
            <b class="tabular-nums" :class="(walletParts.balance || 0) < 0 ? 'fin-debt-num' : ''">{{ formatCurrency(walletParts.balance || 0) }}</b>
          </div>
          <p class="fin-note">{{ t('owner.financePage.walletNotCashNote') }}</p>
        </details>
        </template>
      </section>
      <section class="fin-card" :aria-label="t('owner.financePage.bookCashTitle')">
        <h2>{{ t('owner.financePage.bookCashTitle') }}</h2>
        <p class="fin-note">{{ t('owner.financePage.bookCashHint') }}</p>
        <AppVenusSpinner v-if="financeAuthPending || pending" size="sm" :label="t('common.loading')" />
        <template v-else>
        <div class="fin-row">
          <span>{{ t('owner.financePage.bookCashInTill') }}</span>
          <b class="tabular-nums">{{ formatCurrency(cashBook?.inTill || 0) }}</b>
        </div>
        <div class="fin-row">
          <span>{{ t('owner.financePage.bookCashReturnsOwed') }}</span>
          <b class="tabular-nums" :class="(cashBook?.returnsOwed || 0) > 0 ? 'fin-owed' : ''">{{ formatCurrency(cashBook?.returnsOwed || 0) }}</b>
        </div>
        <div v-if="showTransactions" class="fin-btns">
          <button type="button" class="fin-btn sec" @click="bookRail = 'cash'; ownerTab = 'tx'">
            {{ t('owner.financePage.bookFilterCash') }}
          </button>
        </div>
        </template>
      </section>
    </div>

    <div v-if="showFinancePage && ownerTab === 'tx'" class="fin-tabs" role="tablist" :aria-label="t('owner.financePage.booksTitle')">
      <button type="button" role="tab" :aria-selected="bookRail === 'all'" @click="bookRail = 'all'">
        {{ t('owner.financePage.bookFilterAll') }}
      </button>
      <button type="button" role="tab" :aria-selected="bookRail === 'cash'" @click="bookRail = 'cash'">
        {{ t('owner.financePage.bookFilterCash') }}
      </button>
      <button type="button" role="tab" :aria-selected="bookRail === 'online'" @click="bookRail = 'online'">
        {{ t('owner.financePage.bookFilterOnline') }}
      </button>
    </div>

    <AppAsyncState v-if="showFinancePage" :pending="pending" :error="error" skeleton-variant="stat-grid">
      <div class="canva-finance-wide">
      <div v-if="showReports && ownerTab === 'overview'" class="space-y-2">
        <div class="fin-today">
          <template v-for="chip in summaryChips" :key="chip.key">
            <button
              v-if="chip.key === 'pendingSettlement'"
              type="button"
              class="canva-finance-chip canva-finance-chip-link"
              @click="showUnpaidList"
            >
              <p class="canva-finance-chip-label">{{ chip.label }}</p>
              <p class="canva-finance-chip-value">{{ chip.value }}</p>
            </button>
            <div v-else class="canva-finance-chip">
              <p class="canva-finance-chip-label">{{ chip.label }}</p>
              <p class="canva-finance-chip-value">{{ chip.value }}</p>
            </div>
          </template>
        </div>
        <p class="text-start text-[11px] leading-5 text-brand-gray-500">{{ t('owner.financePage.todayRangeNote') }}</p>
        <p v-if="hasUnpaidReceivables" class="text-start text-[11px] leading-5 text-brand-gray-500">
          {{ t('owner.financePage.unpaidChipHint') }}
          <button type="button" class="canva-finance-unpaid-cta ms-1" @click="showUnpaidList">
            {{ t('owner.financePage.unpaidChipCta') }}
          </button>
          {{ t('owner.financePage.unpaidChipClear') }}
        </p>
      </div>

      <div v-if="showReports && ownerTab === 'reports'" class="fin-card">
        <p class="text-start text-xs text-brand-gray-500">{{ t('owner.financePage.paymentBreakdownHint') }}</p>
        <div class="owner-fin-method-head mt-2 flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-bold text-brand-navy">{{ t('owner.financePage.paymentMethodTitle') }}</h2>
          <div class="owner-fin-method-legend flex items-center gap-3 text-[10px] font-bold text-brand-gray-600">
            <span class="inline-flex items-center gap-1">
              <span class="canva-finance-legend-swatch bg-brand-primary" />
              {{ t('owner.financePage.methodCash') }}
            </span>
            <span class="inline-flex items-center gap-1">
              <span class="canva-finance-legend-swatch" style="background:#e0a82e" />
              {{ t('owner.financePage.methodCashless') }}
            </span>
          </div>
        </div>
        <template v-if="hasPaidMethodShare">
          <div class="canva-finance-method-bar mt-3" role="img" :aria-label="t('owner.financePage.paymentMethodTitle')">
            <span
              class="canva-finance-method-segment bg-brand-primary"
              :style="{ width: `${cashPct}%` }"
              :title="`${t('owner.financePage.methodCash')} ${formatNumber(cashPct)}٪`"
            />
            <span
              class="canva-finance-method-segment"
              :style="{ width: `${ipgPct}%`, background: '#e0a82e' }"
              :title="`${t('owner.financePage.methodCashless')} ${formatNumber(ipgPct)}٪`"
            />
          </div>
          <div class="owner-fin-method-pct mt-2 flex justify-between text-xs font-bold text-brand-navy">
            <span>{{ formatNumber(cashPct) }}٪ {{ t('owner.financePage.methodCash') }}</span>
            <span>{{ formatNumber(ipgPct) }}٪ {{ t('owner.financePage.methodCashless') }}</span>
          </div>
        </template>
        <p v-else class="mt-3 text-start text-xs text-brand-gray-500">{{ t('owner.financePage.paymentMethodEmpty') }}</p>
        <p v-if="unpaidPct > 0" class="mt-2 text-[11px] text-brand-gray-500">
          {{ t('owner.financePage.unpaidShareNote', { pct: formatNumber(unpaidPct) }) }}
        </p>
      </div>

      <div v-if="showTransactions && ownerTab === 'tx'" id="owner-finance-tx" class="canva-finance-tx-col space-y-3">
        <h2 class="text-start text-base font-bold text-brand-navy">{{ t('owner.financePage.recentTransactions') }}</h2>
        <OwnerFinanceTxFilters
          v-model:session="sessionFilter"
          v-model:booking-kind="bookingKind"
          v-model:package-seat-kind="packageSeatKind"
          v-model:payment="paymentFilter"
          v-model:legend="legendFilter"
          v-model:guest="guestQuery"
          v-model:discount-code="discountQuery"
          v-model:reserved-from="reservedFrom"
          v-model:reserved-to="reservedTo"
          v-model:paid-from="paidFrom"
          v-model:paid-to="paidTo"
          v-model:sort-key="sortKey"
          v-model:sort-dir="sortDir"
          :defaults="financeTxFilterDefaults"
          :show-session="!pilotNoCoach"
          sort-mode="narrow"
          @cleared="onFinanceTxFiltersCleared"
        />
        <button type="button" class="canva-black-cta w-full" @click="downloadExcel">
          {{ t('owner.financeTable.downloadExcel') }}
        </button>
        <div v-if="visibleTransactions.length" class="canva-finance-tx-grid">
          <button
            v-for="tx in visibleTransactions"
            :key="tx.id"
            type="button"
            class="canva-finance-tx-card"
            @click="openTx(tx)"
          >
            <div class="min-w-0 flex-1 text-start">
              <p class="text-sm font-bold text-brand-navy">{{ tx.reservationLabel }}</p>
              <p class="mt-0.5 text-xs tabular-nums text-brand-gray-600">
                {{ stampDate(tx.reservedAt) }}
                <bdi dir="ltr">{{ stampTime(tx.reservedAt) }}</bdi>
              </p>
              <p v-if="tx.paidAt" class="mt-0.5 text-xs tabular-nums text-brand-gray-500">
                {{ t('owner.financeTable.paidAt') }}
                {{ stampDate(tx.paidAt) }}
                <bdi dir="ltr">{{ stampTime(tx.paidAt) }}</bdi>
              </p>
              <p class="mt-0.5 text-xs text-brand-gray-600">{{ tx.guestName || '—' }}</p>
              <span class="canva-slot-coach-chip mt-1">{{ rowTypeLabel(tx) }}</span>
              <p v-if="seasonSeriesSubline(tx)" class="mt-0.5 text-[11px] text-brand-gray-600">{{ seasonSeriesSubline(tx) }}</p>
            </div>
            <div class="shrink-0 text-start">
              <p class="text-sm font-bold text-brand-navy">{{ formatCurrency(tx.amount) }}</p>
              <p v-if="showSessionValue(tx)" class="mt-0.5 text-[11px] tabular-nums text-brand-gray-500">
                {{ t('owner.financeTable.sessionValue') }}
                {{ formatCurrency(Number(tx.sessionValue || 0)) }}
              </p>
              <span class="canva-finance-method-badge mt-1" :class="methodBadgeClass(tx)">
                {{ methodBadgeLabel(tx) }}
              </span>
            </div>
          </button>
        </div>
        <div v-if="visibleTransactions.length" class="canva-finance-table-wrap">
          <table class="canva-finance-table">
            <thead>
              <tr>
                <th :aria-sort="ariaSort('reservation')">
                  <button type="button" class="canva-finance-sort" @click="toggleSort('reservation')">
                    {{ t('owner.financeTable.reservation') }}
                    <span v-if="sortKey === 'reservation'" aria-hidden="true">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
                  </button>
                </th>
                <th :aria-sort="ariaSort('reservedAt')">
                  <button type="button" class="canva-finance-sort" @click="toggleSort('reservedAt')">
                    {{ t('owner.financeTable.reservedAt') }}
                    <span v-if="sortKey === 'reservedAt'" aria-hidden="true">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
                  </button>
                </th>
                <th :aria-sort="ariaSort('paidAt')">
                  <button type="button" class="canva-finance-sort" @click="toggleSort('paidAt')">
                    {{ t('owner.financeTable.paidAt') }}
                    <span v-if="sortKey === 'paidAt'" aria-hidden="true">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
                  </button>
                </th>
                <th :aria-sort="ariaSort('guest')">
                  <button type="button" class="canva-finance-sort" @click="toggleSort('guest')">
                    {{ t('owner.financeTable.guest') }}
                    <span v-if="sortKey === 'guest'" aria-hidden="true">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
                  </button>
                </th>
                <th>{{ t('owner.financeTable.rowType') }}</th>
                <th :aria-sort="ariaSort('method')">
                  <button type="button" class="canva-finance-sort" @click="toggleSort('method')">
                    {{ t('owner.financeTable.method') }}
                    <span v-if="sortKey === 'method'" aria-hidden="true">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
                  </button>
                </th>
                <th :aria-sort="ariaSort('amount')">
                  <button type="button" class="canva-finance-sort" @click="toggleSort('amount')">
                    {{ t('owner.financeTable.income') }}
                    <span v-if="sortKey === 'amount'" aria-hidden="true">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="tx in visibleTransactions" :key="`desk-${tx.id}`">
                <td>
                  <button type="button" class="canva-finance-table-btn font-bold text-brand-navy" @click="openTx(tx)">
                    {{ tx.reservationLabel }}
                  </button>
                </td>
                <td class="tabular-nums">
                  {{ stampDate(tx.reservedAt) }}
                  <bdi dir="ltr">{{ stampTime(tx.reservedAt) }}</bdi>
                </td>
                <td class="tabular-nums">
                  <template v-if="tx.paidAt">
                    {{ stampDate(tx.paidAt) }}
                    <bdi dir="ltr">{{ stampTime(tx.paidAt) }}</bdi>
                  </template>
                  <template v-else>—</template>
                </td>
                <td>{{ tx.guestName || '—' }}</td>
                <td>
                  <span>{{ rowTypeLabel(tx) }}</span>
                  <span v-if="seasonSeriesSubline(tx)" class="mt-0.5 block text-[11px] font-normal text-brand-gray-600">{{ seasonSeriesSubline(tx) }}</span>
                </td>
                <td>
                  <span class="canva-finance-method-badge" :class="methodBadgeClass(tx)">
                    {{ methodBadgeLabel(tx) }}
                  </span>
                </td>
                <td class="tabular-nums font-bold">
                  <div>{{ formatCurrency(tx.amount) }}</div>
                  <div v-if="showSessionValue(tx)" class="mt-0.5 text-[11px] font-normal text-brand-gray-500">
                    {{ t('owner.financeTable.sessionValue') }}
                    {{ formatCurrency(Number(tx.sessionValue || 0)) }}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="border border-dashed border-brand-gray-200 px-3 py-8 text-center text-sm text-brand-gray-500" style="border-radius: var(--sz-canva-radius);">{{ (data?.transactions?.length || 0) > 0 ? t('owner.financePage.emptyFiltered') : t('owner.financePage.emptyTx') }}</p>
      </div>

      <div v-if="showTransactions && (ownerTab === 'overview' || ownerTab === 'tx') && bookRail !== 'online' && deskCashReturnsOwed.length" class="canva-panel space-y-3">
        <h2 class="text-base font-bold text-brand-navy">{{ t('owner.financePage.deskCashReturnsTitle') }}</h2>
        <p class="text-sm text-brand-gray-600 text-start">{{ t('owner.financePage.deskCashReturnsHint') }}</p>
        <p v-if="cashAckError" class="text-sm text-red-600 text-start" role="alert">{{ cashAckError }}</p>
        <ul class="space-y-2">
          <li
            v-for="row in deskCashReturnsOwed"
            :key="row.paymentId"
            class="flex flex-wrap items-center justify-between gap-2 border border-brand-gray-200 bg-brand-cream px-3 py-2"
          >
            <div class="text-start text-sm">
              <p class="font-bold text-brand-navy">{{ row.guestName || '—' }} · {{ formatCurrency(row.amount) }}</p>
              <p class="text-xs text-brand-gray-600">
                <template v-if="row.courtName">{{ row.courtName }} · </template>
                <template v-if="row.date">{{ formatDate(row.date) }}</template>
                <template v-if="row.startTime"> · <bdi dir="ltr">{{ formatTimeLabel(row.startTime) }}</bdi></template>
              </p>
            </div>
            <button
              type="button"
              class="canva-gate-btn-secondary shrink-0"
              :disabled="cashAckBusyId === row.paymentId"
              @click="ackDeskCashReturn(row.paymentId)"
            >
              {{ cashAckBusyId === row.paymentId ? t('common.loading') : t('owner.ackCashReturn') }}
            </button>
          </li>
        </ul>
      </div>

      <div v-if="showReports && ownerTab === 'tx' && bookRail !== 'cash' && walletStatement.length" class="canva-panel space-y-2 text-start">
        <h2 class="text-base font-bold text-brand-navy">{{ t('owner.financePage.walletStatementTitle') }}</h2>
        <p class="text-xs text-brand-gray-600">{{ t('owner.financePage.walletStatementHint') }}</p>
        <div
          v-for="row in walletStatement.slice(0, 12)"
          :key="row.id"
          class="flex items-start justify-between gap-2 border border-brand-gray-200 px-3 py-2 text-xs"
          style="border-radius: var(--sz-canva-radius);"
        >
          <div class="min-w-0 text-start">
            <p class="font-bold text-brand-navy">{{ walletStatementLabel(row.type) }}</p>
            <p class="text-brand-gray-500">{{ formatDate(row.createdAt) }}</p>
            <p class="text-brand-gray-500">
              {{ t('owner.financePage.walletBalanceAfter', { amount: formatCurrency(row.balanceAfter) }) }}
            </p>
          </div>
          <span
            class="shrink-0 tabular-nums font-bold"
            :class="row.signedAmount >= 0 ? 'text-emerald-700' : 'text-red-600'"
            dir="ltr"
          >{{ row.signedAmount >= 0 ? '+' : '' }}{{ formatCurrency(row.signedAmount) }}</span>
        </div>
      </div>

      <div v-if="showReports && ownerTab === 'reports'" class="fin-card fin-stack">
        <p class="fin-alert fin-alert-gry">{{ t('owner.financePage.lifetimeReportLink', { amount: formatCurrency(lifetimeCollected) }) }}</p>
        <p class="fin-note">{{ t('owner.financePage.periodNotBooksNote') }}</p>
        <NuxtLink :to="localePath('/owner/finance/report')" class="canva-black-cta inline-flex">
          {{ t('owner.financePage.advancedReport') }}
        </NuxtLink>
      </div>

      <div v-if="showPayoutsSection && ownerTab === 'payout'" class="fin-card fin-stack">
        <h2 class="text-base font-bold text-brand-navy">{{ t('owner.financePage.payoutsTitle') }}</h2>
        <p v-if="commissionPct == null" class="text-sm text-brand-gray-500">
          {{ t('owner.financePage.commissionUnsettled') }}
        </p>
        <p v-else class="text-sm text-brand-gray-600">
          {{ t('owner.financePage.commissionNote', { pct: formatNumber(commissionPct) }) }}
        </p>
        <p v-if="ledgerHasPastRate" class="text-xs text-brand-gray-600" role="note">
          {{ t('owner.financePage.commissionPastRateNote') }}
        </p>
        <p class="text-xs font-bold text-red-600 text-start" role="note">
          {{ t('owner.financePage.payoutOwnerOnlyNotice') }}
        </p>
        <div class="flex items-center justify-between gap-3 border border-brand-gray-200 bg-brand-cream px-3 py-3" style="border-radius: var(--sz-canva-radius);">
          <span class="text-sm text-brand-gray-600">{{ t('owner.financePage.walletWithdrawableNow') }}</span>
          <span class="text-base font-bold tabular-nums text-brand-navy" dir="ltr">{{ formatCurrency(heroWithdrawable) }}</span>
        </div>
        <p class="text-xs text-brand-gray-600 text-start">
          {{ t('owner.financePage.walletOnlineOnlyNote') }}
        </p>
        <p
          v-if="(walletParts.debt || 0) > 0"
          class="text-xs font-bold text-red-600 text-start"
          role="alert"
        >
          {{ t('owner.financePage.walletNegativeNote', { amount: formatCurrency(walletParts.debt || 0) }) }}
        </p>
        <p class="text-xs text-brand-gray-500 text-start">
          {{ t('owner.financePage.cashoutAfterClassNote') }}
        </p>

        <label class="block text-sm text-start">
          <span class="mb-1 block font-bold text-brand-navy">{{ t('owner.financePage.shebaLabel') }}</span>
          <p v-if="shebaStatusMessage" class="mb-2 text-xs text-brand-gray-600">{{ shebaStatusMessage }}</p>
          <p
            v-if="settlement?.pendingShebaRequest?.proposedSheba"
            class="mb-2 text-xs text-brand-primary"
            dir="ltr"
          >
            {{ t('owner.financePage.shebaPendingProposed', { sheba: settlement.pendingShebaRequest.proposedSheba }) }}
          </p>
          <AppShebaInput
            v-model="shebaInput"
            :placeholder="t('owner.financePage.shebaPlaceholder')"
          />
        </label>
        <button
          type="button"
          class="canva-gate-btn-secondary w-full"
          :disabled="payoutBusy"
          @click="saveSheba"
        >
          {{ t('owner.settingsPage.saveChanges') }}
        </button>

        <label class="block text-sm text-start">
          <span class="mb-1 block font-bold text-brand-navy">{{ t('owner.financePage.withdrawAmount') }}</span>
          <p v-if="!settlement?.sheba" class="mb-1 text-xs text-brand-primary">{{ t('owner.financePage.shebaRequired') }}</p>
          <AppNumericInput
            v-model="withdrawAmount"
            :min="1"
          />
          <p v-if="withdrawAmountInlineError" class="mt-1 text-start text-xs text-brand-primary">{{ withdrawAmountInlineError }}</p>
        </label>
        <button
          type="button"
          class="canva-cta w-full"
          :disabled="withdrawSubmitBlocked"
          @click="submitWithdraw"
        >
          {{ t('owner.financePage.withdrawRequest') }}
        </button>

        <p v-if="payoutError" class="canva-flash-error text-start text-xs">{{ payoutError }}</p>
        <p v-else-if="payoutSuccess" class="text-start text-xs font-bold text-brand-navy">{{ payoutSuccess }}</p>

        <div v-if="settlement?.pendingWithdraws?.length" class="space-y-2 text-start">
          <p class="text-sm font-bold text-brand-navy">{{ t('owner.financePage.withdrawPending') }}</p>
          <div
            v-for="req in settlement.pendingWithdraws"
            :key="req.id"
            class="flex items-center justify-between gap-2 border border-brand-gray-200 px-3 py-2 text-xs"
            style="border-radius: var(--sz-canva-radius);"
          >
            <span class="tabular-nums" dir="ltr">{{ formatCurrency(req.amount) }}</span>
            <span class="text-brand-gray-600">{{ t('owner.financePage.withdrawPending') }}</span>
          </div>
        </div>

        <div v-if="settlement?.ledger?.length" class="space-y-2 text-start">
          <p class="text-sm font-bold text-brand-navy">{{ t('owner.financePage.ledgerTitle') }}</p>
          <div
            v-for="entry in settlement.ledger.slice(0, 5)"
            :key="entry.id"
            class="flex items-center justify-between gap-2 border border-brand-gray-200 px-3 py-2 text-xs"
            style="border-radius: var(--sz-canva-radius);"
          >
            <span>
              {{ t('owner.financePage.ledgerNet') }}
              <template v-if="entry.clawedBackAt"> · {{ t('owner.financePage.ledgerClawed') }}</template>
              <template v-if="ownerLedgerRowFee(entry)">
                <br>
                <span class="text-brand-gray-500">
                  {{ t('owner.financePage.ledgerRowFee', {
                    gross: formatCurrency(ownerLedgerRowFee(entry)!.gross),
                    pct: formatNumber(ownerLedgerRowFee(entry)!.pct),
                    fee: formatCurrency(ownerLedgerRowFee(entry)!.fee),
                  }) }}
                </span>
              </template>
            </span>
            <span class="tabular-nums font-bold" dir="ltr">{{ formatCurrency(entry.ownerNet) }}</span>
          </div>
        </div>

        <div class="space-y-3 border-t border-brand-gray-200 pt-3 text-start">
          <h3 class="text-sm font-bold text-brand-navy">{{ t('owner.internalTransferTitle') }}</h3>
          <p class="text-xs text-brand-gray-600">{{ t('owner.internalTransferHint') }}</p>
          <label class="block text-sm">
            <span class="mb-1 block font-bold text-brand-navy">{{ t('owner.internalTransferCoach') }}</span>
            <select v-model="transferCoachId" class="neo-select">
              <option value="">{{ t('owner.internalTransferCoach') }}</option>
              <option
                v-for="coach in transferCoaches || []"
                :key="coach.id"
                :value="coach.id"
              >
                {{ coach.nameFa || coach.nameEn || coach.id }}
              </option>
            </select>
          </label>
          <label class="block text-sm">
            <span class="mb-1 block font-bold text-brand-navy">{{ t('owner.internalTransferAmount') }}</span>
            <AppNumericInput v-model="transferAmount" :min="1" />
          </label>
          <label class="block text-sm">
            <span class="mb-1 block font-bold text-brand-navy">{{ t('owner.internalTransferNote') }}</span>
            <input v-model="transferNote" class="neo-input" type="text">
          </label>
          <button
            type="button"
            class="canva-gate-btn-secondary w-full"
            :disabled="transferBusy || !transferCoachId || !transferAmount"
            @click="submitInternalTransfer"
          >
            {{ t('owner.internalTransferSubmit') }}
          </button>
          <p v-if="transferFlash" class="text-xs font-bold text-brand-navy">{{ transferFlash }}</p>
        </div>
        </div>
      </div>
    </AppAsyncState>

    <AppModal
      :open="Boolean(selectedTx)"
      sheet
      patterned
      :title="t('owner.financeTable.detailTitle')"
      max-width-class="canva-phone-shell max-w-sm"
      @close="closeTx"
    >
      <div v-if="selectedTx" class="space-y-1 px-4 pb-5 pt-2 text-sm">
        <div class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.reservation') }}</span>
          <span class="max-w-[60%] text-start font-bold text-brand-navy">{{ selectedTx.reservationLabel || '—' }}</span>
        </div>
        <div class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.reservedAt') }}</span>
          <span class="text-start font-bold tabular-nums text-brand-navy">
            {{ stampDate(selectedTx.reservedAt) || '—' }}
            <bdi dir="ltr">{{ stampTime(selectedTx.reservedAt) }}</bdi>
          </span>
        </div>
        <div class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.paidAt') }}</span>
          <span class="text-start font-bold tabular-nums text-brand-navy">
            <template v-if="selectedTx.paidAt">
              {{ stampDate(selectedTx.paidAt) }}
              <bdi dir="ltr">{{ stampTime(selectedTx.paidAt) }}</bdi>
            </template>
            <template v-else>—</template>
          </span>
        </div>
        <div class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.guest') }}</span>
          <span class="font-bold text-brand-navy">{{ selectedTx.guestName || '—' }}</span>
        </div>
        <div class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.guestMobile') }}</span>
          <bdi dir="ltr" class="font-bold tabular-nums text-brand-navy">{{ selectedTx.guestMobile ? formatPhone(selectedTx.guestMobile) : '—' }}</bdi>
        </div>
        <div class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.rowType') }}</span>
          <span class="font-bold text-brand-navy">
            {{ rowTypeLabel(selectedTx) }}
            <span v-if="seasonSeriesSubline(selectedTx)" class="mt-0.5 block text-xs font-normal text-brand-gray-600">{{ seasonSeriesSubline(selectedTx) }}</span>
          </span>
        </div>
        <div class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.method') }}</span>
          <span class="font-bold text-brand-navy">{{ methodBadgeLabel(selectedTx) }}</span>
        </div>
        <div class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.status') }}</span>
          <span class="font-bold text-brand-navy">{{ bookingStatusLabel(String(selectedTx.bookingStatus || selectedTx.displayStatus || '')) }}</span>
        </div>
        <div v-if="selectedTx.discountCode" class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.discountCode') }}</span>
          <bdi dir="ltr" class="font-bold tabular-nums text-brand-navy">{{ selectedTx.discountCode }}</bdi>
        </div>
        <div v-else-if="selectedTx.complimentary" class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.discountCode') }}</span>
          <span class="font-bold text-brand-navy">{{ t('owner.financeTable.complimentary') }}</span>
        </div>
        <div v-if="selectedTx.discountPercent" class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.discountPercent') }}</span>
          <bdi dir="ltr" class="font-bold tabular-nums text-brand-navy">{{ formatNumber(selectedTx.discountPercent) }}٪</bdi>
        </div>
        <div v-if="selectedTx.discountAmount" class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.discountAmount') }}</span>
          <span class="font-bold text-brand-primary" dir="ltr">−{{ formatCurrency(selectedTx.discountAmount) }}</span>
        </div>
        <div v-if="selectedTx.subtotalBeforeDiscount" class="canva-contact-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.priceBeforeDiscount') }}</span>
          <span class="font-bold tabular-nums text-brand-navy">{{ formatCurrency(selectedTx.subtotalBeforeDiscount) }}</span>
        </div>
        <div class="canva-contact-row" :class="showSessionValue(selectedTx) ? '' : 'border-b-0'">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.income') }}</span>
          <span class="font-bold text-brand-primary">{{ formatCurrency(Number(selectedTx.amount || 0)) }}</span>
        </div>
        <div v-if="showSessionValue(selectedTx)" class="canva-contact-row border-b-0">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.sessionValue') }}</span>
          <span class="font-bold tabular-nums text-brand-navy">{{ formatCurrency(Number(selectedTx.sessionValue || 0)) }}</span>
        </div>
        <button type="button" class="canva-black-cta mt-3" @click="closeTx">{{ t('common.close') }}</button>
      </div>
    </AppModal>

    <OwnerLegalFooter />
  </div>
</template>
