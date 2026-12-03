import { prisma } from "../../lib/prisma";
import { resolveAccountingAccounts, upsertPostedJournalForSource } from "../../lib/accounting";

export interface ReconcileBookItem {
  id: number;
  sourceType: "JOURNAL_LINE" | "FEED_LINE";
  date: string;
  reference?: string;
  payeeOrParty?: string;
  narration: string;
  amount: number;
  direction: "DEPOSIT" | "PAYMENT";
  isCleared: boolean;
  clearedAt?: string;
}

export interface ReconcileSessionData {
  reconciliationId: number;
  bankAccountId: number;
  bankAccountName: string;
  statementDate: string;
  beginningBalance: number;
  endingBalance: number;
  clearedBalance: number;
  difference: number;
  clearedDepositsCount: number;
  clearedDepositsAmount: number;
  clearedPaymentsCount: number;
  clearedPaymentsAmount: number;
  deposits: ReconcileBookItem[];
  payments: ReconcileBookItem[];
}

export type DiscrepancyChangeType =
  | "DELETED"
  | "VOIDED"
  | "UNRECONCILED"
  | "AMOUNT_CHANGED"
  | "DIRECTION_CHANGED"
  | "DATE_CHANGED"
  | "MODIFIED"
  | "BACKDATED_ADDED"
  | "VOIDED_IN_PERIOD"
  | "MODIFIED_IN_PERIOD";

export interface ReconciliationReportTransaction {
  id: number;
  sourceType: "JOURNAL_LINE" | "FEED_LINE";
  transactionId: number;
  journalEntryId?: number | null;
  date: string;
  reference?: string;
  payeeOrParty?: string;
  narration: string;
  amount: number;
  direction: "DEPOSIT" | "PAYMENT";
  clearedAt?: string;
  status:
    | "CLEARED"
    | "UNCLEARED"
    | "DELETED"
    | "VOIDED"
    | "UNRECONCILED"
    | "AMOUNT_CHANGED"
    | "DIRECTION_CHANGED"
    | "DATE_CHANGED"
    | "MODIFIED";
  currentAmount?: number | null;
  currentDate?: string | null;
  currentDirection?: "DEPOSIT" | "PAYMENT" | null;
  discrepancyImpact?: number;
}

export interface ReconciliationDiscrepancyRow {
  id: string;
  scope: "CLEARED_ITEM" | "PERIOD_ACTIVITY";
  changeType: DiscrepancyChangeType;
  sourceType: "JOURNAL_LINE" | "FEED_LINE" | "JOURNAL_ENTRY";
  transactionId: number;
  journalEntryId?: number | null;
  originalDate?: string | null;
  currentDate?: string | null;
  reference?: string;
  narration: string;
  originalDirection?: "DEPOSIT" | "PAYMENT" | null;
  currentDirection?: "DEPOSIT" | "PAYMENT" | null;
  originalAmount: number;
  currentAmount: number;
  effectOnReconciledBalance: number;
  changedAt?: string | null;
  changedBy?: string | null;
  details: string;
}

export interface ReconciliationReportData {
  reconciliation: {
    id: number;
    status: "IN_PROGRESS" | "RECONCILED" | "UNDONE";
    statementDate: string;
    reconciledPeriodStart?: string | null;
    reconciledAt?: string | null;
    reconciledBy?: string | null;
    reconciledByName?: string | null;
    reconciledByEmail?: string | null;
    beginningBalance: number;
    endingBalance: number;
    clearedBalance: number;
    difference: number;
    clearedDepositsCount: number;
    clearedDepositsAmount: number;
    clearedPaymentsCount: number;
    clearedPaymentsAmount: number;
    autoAdjustmentAmount: number;
    autoAdjustmentJournalId?: number | null;
    autoAdjustmentEntryNo?: string | null;
    notes?: string | null;
    bankAccount: {
      id: number;
      bankName: string;
      accountName?: string | null;
      accountNoMasked?: string | null;
      glAccountId?: number | null;
      glAccountCode?: string | null;
      glAccountName?: string | null;
      openingBalance: number;
    };
  };
  summary: {
    beginningBalance: number;
    clearedDepositsCount: number;
    clearedDepositsAmount: number;
    clearedPaymentsCount: number;
    clearedPaymentsAmount: number;
    clearedBalance: number;
    statementEndingBalance: number;
    difference: number;
    autoAdjustmentAmount: number;
    unclearedDepositsCount: number;
    unclearedDepositsAmount: number;
    unclearedPaymentsCount: number;
    unclearedPaymentsAmount: number;
    registerEndingBalanceAsOfStatementDate: number;
    discrepancyCount: number;
    clearedDiscrepancyCount: number;
    totalDiscrepancyImpact: number;
    currentReconciledBalanceAfterChanges: number;
  };
  clearedDeposits: ReconciliationReportTransaction[];
  clearedPayments: ReconciliationReportTransaction[];
  unclearedDeposits: ReconciliationReportTransaction[];
  unclearedPayments: ReconciliationReportTransaction[];
  discrepancies: ReconciliationDiscrepancyRow[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPDATE_GRACE_MS = 5000;

function toIsoDate(value?: Date | string | null): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function signedCashAmount(amount: number, direction: "DEPOSIT" | "PAYMENT"): number {
  return direction === "DEPOSIT" ? Math.abs(amount) : -Math.abs(amount);
}

async function resolveUserLookup(actorRefs: Array<string | null | undefined>) {
  const cleaned = Array.from(
    new Set(
      actorRefs
        .map((v) => String(v ?? "").trim())
        .filter((v) => v.length > 0)
    )
  );
  const uuids = cleaned.filter((v) => UUID_RE.test(v));
  const numericIds = cleaned
    .filter((v) => /^\d+$/.test(v))
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));

  const map = new Map<string, { name: string; email?: string | null }>();
  if (uuids.length === 0 && numericIds.length === 0) return map;

  const orFilters: Array<Record<string, unknown>> = [];
  if (uuids.length > 0) orFilters.push({ id: { in: uuids } });
  if (numericIds.length > 0) orFilters.push({ legacyUserId: { in: numericIds } });

  const users = await prisma.tenantUser.findMany({
    where: { OR: orFilters },
    select: { id: true, fullName: true, email: true, legacyUserId: true },
  });

  for (const u of users) {
    const info = { name: u.fullName || u.email, email: u.email };
    map.set(u.id, info);
    if (u.legacyUserId != null) map.set(String(u.legacyUserId), info);
  }
  return map;
}

function formatActorName(
  rawActor: string | null | undefined,
  userMap: Map<string, { name: string; email?: string | null }>
): { name: string | null; email: string | null } {
  const val = String(rawActor ?? "").trim();
  if (!val) return { name: null, email: null };
  const found = userMap.get(val);
  if (found) return { name: found.name, email: found.email ?? null };
  return { name: val, email: null };
}

export class ReconciliationService {
  /**
   * Retrieves all saved reconciliations for a bank account with resolved user names and discrepancy counts
   */
  static async getHistory(companyId: number, bankAccountId: number) {
    const rows = await prisma.reconciliation.findMany({
      where: { companyId, bankAccountId },
      orderBy: { statementDate: "desc" },
      include: {
        items: true,
      },
    });

    const userMap = await resolveUserLookup(rows.map((r) => r.reconciledBy));

    // Batch-load live journal lines & feed lines for discrepancy badge counts
    const allJournalLineIds = Array.from(
      new Set(rows.flatMap((r) => r.items.filter((i) => i.transactionType === "JOURNAL_LINE").map((i) => i.transactionId)))
    );
    const allFeedLineIds = Array.from(
      new Set(rows.flatMap((r) => r.items.filter((i) => i.transactionType === "FEED_LINE").map((i) => i.transactionId)))
    );

    const [liveLines, liveFeeds] = await Promise.all([
      allJournalLineIds.length
        ? prisma.journalLine.findMany({
            where: { companyId, id: { in: allJournalLineIds } },
            include: { entry: true },
          })
        : Promise.resolve([]),
      allFeedLineIds.length
        ? prisma.bankFeedLine.findMany({
            where: { companyId, id: { in: allFeedLineIds } },
          })
        : Promise.resolve([]),
    ]);

    const lineById = new Map(liveLines.map((l) => [l.id, l]));
    const feedById = new Map(liveFeeds.map((f) => [f.id, f]));

    return rows.map((row) => {
      const actorInfo = formatActorName(row.reconciledBy, userMap);
      let discrepancyCount = 0;

      if (row.status === "RECONCILED") {
        const reconciledMs = row.reconciledAt ? row.reconciledAt.getTime() : null;
        for (const item of row.items) {
          if (item.transactionType === "JOURNAL_LINE") {
            const live = lineById.get(item.transactionId);
            if (!live) {
              discrepancyCount += 1;
              continue;
            }
            const liveDir: "DEPOSIT" | "PAYMENT" = Number(live.debit) > 0 ? "DEPOSIT" : "PAYMENT";
            const liveAmt = liveDir === "DEPOSIT" ? Number(live.debit) : Number(live.credit);
            const liveDateStr = toIsoDate(live.entry.date);
            const snapDateStr = toIsoDate(item.txnDate);
            if (
              live.entry.status === "VOID" ||
              live.reconciliationId !== row.id ||
              Math.abs(liveAmt - item.amount) > 0.01 ||
              liveDir !== item.direction ||
              (snapDateStr && liveDateStr !== snapDateStr) ||
              (reconciledMs && live.entry.updatedAt.getTime() > reconciledMs + UPDATE_GRACE_MS)
            ) {
              discrepancyCount += 1;
            }
          } else if (item.transactionType === "FEED_LINE") {
            const feed = feedById.get(item.transactionId);
            if (!feed || feed.status === "EXCLUDED") {
              discrepancyCount += 1;
              continue;
            }
            const liveDir: "DEPOSIT" | "PAYMENT" = Number(feed.credit) > 0 ? "DEPOSIT" : "PAYMENT";
            const liveAmt = liveDir === "DEPOSIT" ? Number(feed.credit) : Number(feed.debit);
            const liveDateStr = toIsoDate(feed.txnDate);
            const snapDateStr = toIsoDate(item.txnDate);
            if (
              Math.abs(liveAmt - item.amount) > 0.01 ||
              liveDir !== item.direction ||
              (snapDateStr && liveDateStr !== snapDateStr)
            ) {
              discrepancyCount += 1;
            }
          }
        }
      }

      return {
        ...row,
        reconciledByName: actorInfo.name,
        reconciledByEmail: actorInfo.email,
        discrepancyCount,
      };
    });
  }

  /**
   * Starts a new reconciliation or resumes an existing IN_PROGRESS session
   */
  static async startOrResume(
    companyId: number,
    bankAccountId: number,
    statementDateStr: string,
    endingBalance: number,
    actor: string
  ): Promise<ReconcileSessionData> {
    const bankAcc = await prisma.bankAccount.findFirst({
      where: { id: bankAccountId, companyId },
    });
    if (!bankAcc || !bankAcc.accountId) throw new Error("Bank account or GL mapping not found");

    const statementDate = new Date(statementDateStr);

    // Find previous reconciled ending balance to serve as Beginning Balance
    const latestReconciled = await prisma.reconciliation.findFirst({
      where: { companyId, bankAccountId, status: "RECONCILED" },
      orderBy: { statementDate: "desc" },
    });

    const beginningBalance = latestReconciled ? Number(latestReconciled.endingBalance) : Number(bankAcc.openingBalance);

    // Check for existing in-progress reconciliation
    let recon = await prisma.reconciliation.findFirst({
      where: { companyId, bankAccountId, status: "IN_PROGRESS" },
    });

    if (!recon) {
      recon = await prisma.reconciliation.create({
        data: {
          companyId,
          bankAccountId,
          statementDate,
          beginningBalance,
          endingBalance,
          clearedBalance: beginningBalance,
          difference: endingBalance - beginningBalance,
          status: "IN_PROGRESS",
          reconciledBy: actor,
        },
      });
    } else {
      // Update ending balance if changed
      recon = await prisma.reconciliation.update({
        where: { id: recon.id },
        data: {
          statementDate,
          endingBalance,
          difference: endingBalance - recon.clearedBalance,
        },
      });
    }

    // Fetch existing cleared items in this session
    const existingItems = await prisma.reconciliationItem.findMany({
      where: { reconciliationId: recon.id },
    });
    const clearedItemSet = new Set(existingItems.map((i) => `${i.transactionType}:${i.transactionId}`));

    // Fetch uncleared non-void book journal lines on this bank GL account up to statement date
    const journalLines = await prisma.journalLine.findMany({
      where: {
        companyId,
        accountId: bankAcc.accountId,
        entry: {
          date: { lte: statementDate },
          status: { not: "VOID" },
        },
        OR: [{ reconciliationId: null }, { reconciliationId: recon.id }],
      },
      include: { entry: true },
      orderBy: { entry: { date: "asc" } },
    });

    const deposits: ReconcileBookItem[] = [];
    const payments: ReconcileBookItem[] = [];

    for (const jl of journalLines) {
      const isDeposit = Number(jl.debit) > 0;
      const amt = isDeposit ? Number(jl.debit) : Number(jl.credit);
      const isCleared = clearedItemSet.has(`JOURNAL_LINE:${jl.id}`);

      const item: ReconcileBookItem = {
        id: jl.id,
        sourceType: "JOURNAL_LINE",
        date: new Date(jl.entry.date).toISOString().slice(0, 10),
        reference: jl.entry.entryNo,
        narration: jl.narration || jl.entry.narration,
        amount: amt,
        direction: isDeposit ? "DEPOSIT" : "PAYMENT",
        isCleared,
      };

      if (isDeposit) deposits.push(item);
      else payments.push(item);
    }

    // Also fetch categorized feed lines that haven't been reconciled
    const feedLines = await prisma.bankFeedLine.findMany({
      where: {
        companyId,
        bankAccountId,
        status: { in: ["CATEGORIZED", "MATCHED"] },
        txnDate: { lte: statementDate },
      },
      take: 200,
    });

    for (const fl of feedLines) {
      if (fl.linkedTransactionType === "JOURNAL" || fl.linkedTransactionType === "EXPENSE") {
        continue;
      }

      const isDeposit = Number(fl.credit) > 0;
      const amt = isDeposit ? Number(fl.credit) : Number(fl.debit);
      const isCleared = clearedItemSet.has(`FEED_LINE:${fl.id}`);

      const item: ReconcileBookItem = {
        id: fl.id,
        sourceType: "FEED_LINE",
        date: new Date(fl.txnDate).toISOString().slice(0, 10),
        reference: fl.reference || undefined,
        payeeOrParty: fl.payeeHint || undefined,
        narration: fl.descriptionRaw,
        amount: amt,
        direction: isDeposit ? "DEPOSIT" : "PAYMENT",
        isCleared,
      };

      if (isDeposit) deposits.push(item);
      else payments.push(item);
    }

    const clearedDeposits = deposits.filter((d) => d.isCleared);
    const clearedPayments = payments.filter((p) => p.isCleared);

    const clearedDepositsSum = clearedDeposits.reduce((acc, d) => acc + d.amount, 0);
    const clearedPaymentsSum = clearedPayments.reduce((acc, p) => acc + p.amount, 0);

    const clearedBalance = beginningBalance + clearedDepositsSum - clearedPaymentsSum;
    const difference = endingBalance - clearedBalance;

    return {
      reconciliationId: recon.id,
      bankAccountId,
      bankAccountName: `${bankAcc.bankName} - ${bankAcc.accountName || ""}`,
      statementDate: statementDate.toISOString().slice(0, 10),
      beginningBalance,
      endingBalance,
      clearedBalance,
      difference: Math.round(difference * 100) / 100,
      clearedDepositsCount: clearedDeposits.length,
      clearedDepositsAmount: clearedDepositsSum,
      clearedPaymentsCount: clearedPayments.length,
      clearedPaymentsAmount: clearedPaymentsSum,
      deposits,
      payments,
    };
  }

  /**
   * Toggles or updates cleared items in an in-progress reconciliation, saving QBO audit snapshots
   */
  static async updateClearedItems(
    companyId: number,
    reconciliationId: number,
    clearedItems: Array<{ sourceType: "JOURNAL_LINE" | "FEED_LINE"; id: number; amount: number; direction: "DEPOSIT" | "PAYMENT" }>
  ) {
    return prisma.$transaction(async (tx) => {
      const recon = await tx.reconciliation.findFirst({
        where: { id: reconciliationId, companyId, status: "IN_PROGRESS" },
      });
      if (!recon) throw new Error("In-progress reconciliation session not found");

      const jlIds = clearedItems.filter((i) => i.sourceType === "JOURNAL_LINE").map((i) => i.id);
      const flIds = clearedItems.filter((i) => i.sourceType === "FEED_LINE").map((i) => i.id);

      const [journalLines, feedLines] = await Promise.all([
        jlIds.length
          ? tx.journalLine.findMany({
              where: { companyId, id: { in: jlIds } },
              include: { entry: true },
            })
          : Promise.resolve([]),
        flIds.length
          ? tx.bankFeedLine.findMany({
              where: { companyId, id: { in: flIds } },
            })
          : Promise.resolve([]),
      ]);

      const jlMap = new Map(journalLines.map((jl) => [jl.id, jl]));
      const flMap = new Map(feedLines.map((fl) => [fl.id, fl]));

      await tx.reconciliationItem.deleteMany({ where: { reconciliationId } });

      let depCount = 0;
      let depSum = 0;
      let pmtCount = 0;
      let pmtSum = 0;

      for (const item of clearedItems) {
        let journalEntryId: number | null = null;
        let txnDate: Date | null = null;
        let reference: string | null = null;
        let narration: string | null = null;

        if (item.sourceType === "JOURNAL_LINE") {
          const jl = jlMap.get(item.id);
          if (jl) {
            journalEntryId = jl.entryId;
            txnDate = jl.entry.date;
            reference = jl.entry.entryNo;
            narration = jl.narration || jl.entry.narration;
          }
        } else if (item.sourceType === "FEED_LINE") {
          const fl = flMap.get(item.id);
          if (fl) {
            txnDate = fl.txnDate;
            reference = fl.reference || fl.payeeHint || null;
            narration = fl.descriptionRaw;
          }
        }

        await tx.reconciliationItem.create({
          data: {
            companyId,
            reconciliationId,
            transactionType: item.sourceType,
            transactionId: item.id,
            journalEntryId,
            txnDate,
            reference,
            narration,
            amount: item.amount,
            direction: item.direction,
          },
        });

        if (item.direction === "DEPOSIT") {
          depCount += 1;
          depSum += item.amount;
        } else {
          pmtCount += 1;
          pmtSum += item.amount;
        }
      }

      const clearedBalance = recon.beginningBalance + depSum - pmtSum;
      const difference = Math.round((recon.endingBalance - clearedBalance) * 100) / 100;

      await tx.reconciliation.update({
        where: { id: reconciliationId },
        data: {
          clearedBalance,
          difference,
          clearedDepositsCount: depCount,
          clearedDepositsAmount: depSum,
          clearedPaymentsCount: pmtCount,
          clearedPaymentsAmount: pmtSum,
        },
      });

      return { clearedBalance, difference };
    });
  }

  /**
   * Finishes reconciliation: locks cleared lines, snapshots item metadata, handles discrepancy journal if requested
   */
  static async finish(
    companyId: number,
    reconciliationId: number,
    autoAdjust: boolean,
    actor: string
  ) {
    return prisma.$transaction(async (tx) => {
      const recon = await tx.reconciliation.findFirst({
        where: { id: reconciliationId, companyId, status: "IN_PROGRESS" },
        include: { bankAccount: true },
      });
      if (!recon) throw new Error("In-progress reconciliation not found");

      let autoAdjustJournalId: number | undefined;

      if (Math.abs(recon.difference) > 0.01) {
        if (!autoAdjust) {
          throw new Error(
            `Reconciliation difference is ₹${recon.difference}. Difference must be 0.00 to finish, or auto-adjustment must be approved.`
          );
        }

        const accounts = await resolveAccountingAccounts(tx, companyId, actor);
        const bankGl = recon.bankAccount.accountId!;
        const isPositive = recon.difference > 0;
        const absDiff = Math.abs(recon.difference);

        const jnl = await upsertPostedJournalForSource(tx, {
          companyId,
          sourceKey: `RECON_ADJUST:${recon.id}`,
          entryPrefix: "REC",
          date: new Date(recon.statementDate),
          narration: `Bank Reconciliation auto-adjustment for ${recon.bankAccount.bankName} statement ending ${recon.statementDate.toISOString().slice(0, 10)}`,
          actor,
          lines: isPositive
            ? [
                { accountId: bankGl, debit: absDiff, narration: "Reconciliation discrepancy adjustment" },
                { accountId: accounts.cashId, credit: absDiff, narration: "Reconciliation Discrepancy Account" },
              ]
            : [
                { accountId: accounts.cashId, debit: absDiff, narration: "Reconciliation Discrepancy Account" },
                { accountId: bankGl, credit: absDiff, narration: "Reconciliation discrepancy adjustment" },
              ],
        });

        autoAdjustJournalId = jnl?.id || undefined;
      }

      const items = await tx.reconciliationItem.findMany({
        where: { reconciliationId },
      });

      const jlIds = items.filter((i) => i.transactionType === "JOURNAL_LINE").map((i) => i.transactionId);
      const flIds = items.filter((i) => i.transactionType === "FEED_LINE").map((i) => i.transactionId);

      const [journalLines, feedLines] = await Promise.all([
        jlIds.length
          ? tx.journalLine.findMany({ where: { companyId, id: { in: jlIds } }, include: { entry: true } })
          : Promise.resolve([]),
        flIds.length
          ? tx.bankFeedLine.findMany({ where: { companyId, id: { in: flIds } } })
          : Promise.resolve([]),
      ]);
      const jlMap = new Map(journalLines.map((jl) => [jl.id, jl]));
      const flMap = new Map(feedLines.map((fl) => [fl.id, fl]));

      const now = new Date();
      for (const it of items) {
        if (it.transactionType === "JOURNAL_LINE") {
          const jl = jlMap.get(it.transactionId);
          if (jl) {
            await tx.journalLine.updateMany({
              where: { id: it.transactionId, companyId },
              data: {
                reconciliationId: recon.id,
                clearedAt: now,
              },
            });
            if (!it.journalEntryId || !it.txnDate || !it.reference || !it.narration) {
              await tx.reconciliationItem.update({
                where: { id: it.id },
                data: {
                  journalEntryId: it.journalEntryId ?? jl.entryId,
                  txnDate: it.txnDate ?? jl.entry.date,
                  reference: it.reference ?? jl.entry.entryNo,
                  narration: it.narration ?? (jl.narration || jl.entry.narration),
                },
              });
            }
          }
        } else if (it.transactionType === "FEED_LINE") {
          const fl = flMap.get(it.transactionId);
          if (fl && (!it.txnDate || !it.narration)) {
            await tx.reconciliationItem.update({
              where: { id: it.id },
              data: {
                txnDate: it.txnDate ?? fl.txnDate,
                reference: it.reference ?? (fl.reference || fl.payeeHint || null),
                narration: it.narration ?? fl.descriptionRaw,
              },
            });
          }
        }
      }

      await tx.reconciliation.update({
        where: { id: reconciliationId },
        data: {
          status: "RECONCILED",
          difference: 0,
          autoAdjustmentAmount: recon.difference,
          autoAdjustmentJournalId: autoAdjustJournalId ?? null,
          reconciledBy: actor,
          reconciledAt: now,
        },
      });

      return { success: true, autoAdjustmentJournalId: autoAdjustJournalId };
    });
  }

  /**
   * QuickBooks Online style Reconciliation Report:
   * - Full Statement Summary & Book Register Summary
   * - Cleared Deposits & Cleared Payments transaction breakdown
   * - Uncleared Deposits & Uncleared Payments as of Statement Ending Date
   * - Post-reconciliation Change / Deletion Audit ("Reconciliation Discrepancies")
   */
  static async getReport(
    companyId: number,
    bankAccountId: number,
    reconciliationId: number
  ): Promise<ReconciliationReportData> {
    const recon = await prisma.reconciliation.findFirst({
      where: { id: reconciliationId, companyId, bankAccountId },
      include: {
        bankAccount: true,
        items: { orderBy: { id: "asc" } },
      },
    });
    if (!recon) throw new Error("Reconciliation report not found");

    const glAccount = recon.bankAccount.accountId
      ? await prisma.account.findFirst({
          where: { id: recon.bankAccount.accountId, companyId },
          select: { id: true, code: true, name: true },
        })
      : null;

    // Previous reconciled session (for reconciled period start reference)
    const previousRecon = await prisma.reconciliation.findFirst({
      where: {
        companyId,
        bankAccountId,
        status: "RECONCILED",
        statementDate: { lt: recon.statementDate },
      },
      orderBy: { statementDate: "desc" },
    });

    const autoAdjustEntry = recon.autoAdjustmentJournalId
      ? await prisma.journalEntry.findFirst({
          where: { id: recon.autoAdjustmentJournalId, companyId },
          select: { id: true, entryNo: true },
        })
      : null;

    // Collect referenced item IDs
    const clearedJlIds = recon.items
      .filter((i) => i.transactionType === "JOURNAL_LINE")
      .map((i) => i.transactionId);
    const clearedFeedIds = recon.items
      .filter((i) => i.transactionType === "FEED_LINE")
      .map((i) => i.transactionId);
    const snapshotEntryIds = Array.from(
      new Set(
        recon.items
          .map((i) => i.journalEntryId)
          .filter((id): id is number => typeof id === "number" && id > 0)
      )
    );

    const [clearedLiveLines, clearedLiveFeeds, snapshotParentEntries, priorReconciledRecons] = await Promise.all([
      clearedJlIds.length
        ? prisma.journalLine.findMany({
            where: { companyId, id: { in: clearedJlIds } },
            include: { entry: true },
          })
        : Promise.resolve([]),
      clearedFeedIds.length
        ? prisma.bankFeedLine.findMany({
            where: { companyId, id: { in: clearedFeedIds } },
          })
        : Promise.resolve([]),
      snapshotEntryIds.length
        ? prisma.journalEntry.findMany({
            where: { companyId, id: { in: snapshotEntryIds } },
            include: { lines: true },
          })
        : Promise.resolve([]),
      prisma.reconciliation.findMany({
        where: {
          companyId,
          bankAccountId,
          status: "RECONCILED",
          statementDate: { lt: recon.statementDate },
        },
        select: { id: true },
      }),
    ]);

    const priorReconIds = new Set(priorReconciledRecons.map((r) => r.id));
    const clearedLineMap = new Map(clearedLiveLines.map((l) => [l.id, l]));
    const clearedFeedMap = new Map(clearedLiveFeeds.map((f) => [f.id, f]));
    const parentEntryMap = new Map(snapshotParentEntries.map((e) => [e.id, e]));

    const reconciledAtDate = recon.reconciledAt ?? null;
    const statementDateStr = toIsoDate(recon.statementDate);

    // Query AuditEvents after reconciliation to attribute edits/voids/deletions to actors when available
    const auditEventsAfterRecon =
      reconciledAtDate && recon.status === "RECONCILED"
        ? await prisma.auditEvent.findMany({
            where: {
              companyId,
              occurredAt: { gt: reconciledAtDate },
            },
            orderBy: { occurredAt: "desc" },
            take: 200,
          })
        : [];

    const auditByEntryKey = new Map<string, { actorName: string; occurredAt: Date; summary: string }>();
    for (const ev of auditEventsAfterRecon) {
      const key = `${ev.entityType}:${ev.entityId}`;
      if (!auditByEntryKey.has(key)) {
        auditByEntryKey.set(key, {
          actorName: ev.actorName,
          occurredAt: ev.occurredAt,
          summary: ev.summary,
        });
      }
      if (ev.entityNumber && !auditByEntryKey.has(`NUM:${ev.entityNumber}`)) {
        auditByEntryKey.set(`NUM:${ev.entityNumber}`, {
          actorName: ev.actorName,
          occurredAt: ev.occurredAt,
          summary: ev.summary,
        });
      }
    }

    // Also inspect all GL journal lines & bank feed lines up to statementDate for uncleared + period activity audit
    const [allBankGlLinesUpToStmt, allFeedLinesUpToStmt] = await Promise.all([
      recon.bankAccount.accountId
        ? prisma.journalLine.findMany({
            where: {
              companyId,
              accountId: recon.bankAccount.accountId,
              entry: {
                date: { lte: recon.statementDate },
              },
            },
            include: { entry: true },
            orderBy: { entry: { date: "asc" } },
          })
        : Promise.resolve([]),
      prisma.bankFeedLine.findMany({
        where: {
          companyId,
          bankAccountId,
          status: { in: ["CATEGORIZED", "MATCHED"] },
          txnDate: { lte: recon.statementDate },
        },
        orderBy: { txnDate: "asc" },
        take: 500,
      }),
    ]);

    // Collect user IDs for human-readable actor names
    const actorCandidates: Array<string | null | undefined> = [recon.reconciledBy];
    for (const l of clearedLiveLines) {
      actorCandidates.push(l.entry.postedBy, l.entry.createdBy);
    }
    for (const l of allBankGlLinesUpToStmt) {
      actorCandidates.push(l.entry.postedBy, l.entry.createdBy);
    }
    const userMap = await resolveUserLookup(actorCandidates);
    const reconActor = formatActorName(recon.reconciledBy, userMap);

    const clearedDeposits: ReconciliationReportTransaction[] = [];
    const clearedPayments: ReconciliationReportTransaction[] = [];
    const discrepancies: ReconciliationDiscrepancyRow[] = [];
    const accountedEntryIds = new Set<number>();

    // 1. Evaluate Cleared Transactions & Post-Reconciliation Item Discrepancies
    for (const item of recon.items) {
      const origDir: "DEPOSIT" | "PAYMENT" = item.direction === "PAYMENT" ? "PAYMENT" : "DEPOSIT";
      const origSigned = signedCashAmount(item.amount, origDir);
      let rowStatus: ReconciliationReportTransaction["status"] = "CLEARED";
      let displayDate = toIsoDate(item.txnDate) || statementDateStr;
      let displayRef = item.reference || undefined;
      let displayNarration = item.narration || `${item.transactionType} #${item.transactionId}`;
      let payeeOrParty: string | undefined;
      let currentAmount: number | null = item.amount;
      let currentDate: string | null = displayDate;
      let currentDirection: "DEPOSIT" | "PAYMENT" | null = origDir;
      let discrepancyImpact = 0;

      if (item.transactionType === "JOURNAL_LINE") {
        const liveLine = clearedLineMap.get(item.transactionId);
        if (liveLine) {
          accountedEntryIds.add(liveLine.entryId);
          const liveEntry = liveLine.entry;
          const liveDir: "DEPOSIT" | "PAYMENT" = Number(liveLine.debit) > 0 ? "DEPOSIT" : "PAYMENT";
          const liveAmt = liveDir === "DEPOSIT" ? Number(liveLine.debit) : Number(liveLine.credit);
          const liveDateStr = toIsoDate(liveEntry.date);
          const snapDateStr = toIsoDate(item.txnDate);

          displayDate = snapDateStr || liveDateStr;
          displayRef = item.reference || liveEntry.entryNo;
          displayNarration = item.narration || liveLine.narration || liveEntry.narration;
          currentAmount = liveEntry.status === "VOID" ? 0 : liveAmt;
          currentDate = liveDateStr;
          currentDirection = liveDir;

          const auditHit =
            auditByEntryKey.get(`JournalEntry:${liveEntry.id}`) ||
            auditByEntryKey.get(`NUM:${liveEntry.entryNo}`);
          const fallbackActor = formatActorName(liveEntry.postedBy || liveEntry.createdBy, userMap).name;

          if (recon.status === "RECONCILED") {
            if (liveEntry.status === "VOID") {
              rowStatus = "VOIDED";
              discrepancyImpact = round2(0 - origSigned);
              discrepancies.push({
                id: `cleared-jl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: "VOIDED",
                sourceType: "JOURNAL_LINE",
                transactionId: item.transactionId,
                journalEntryId: liveEntry.id,
                originalDate: displayDate,
                currentDate: liveDateStr,
                reference: displayRef,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: liveDir,
                originalAmount: item.amount,
                currentAmount: 0,
                effectOnReconciledBalance: discrepancyImpact,
                changedAt: (auditHit?.occurredAt ?? liveEntry.updatedAt).toISOString(),
                changedBy: auditHit?.actorName ?? fallbackActor,
                details: `Transaction ${liveEntry.entryNo} was voided/reversed after reconciliation.`,
              });
            } else if (liveLine.reconciliationId !== recon.id) {
              rowStatus = "UNRECONCILED";
              discrepancyImpact = round2(0 - origSigned);
              discrepancies.push({
                id: `cleared-jl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: "UNRECONCILED",
                sourceType: "JOURNAL_LINE",
                transactionId: item.transactionId,
                journalEntryId: liveEntry.id,
                originalDate: displayDate,
                currentDate: liveDateStr,
                reference: displayRef,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: liveDir,
                originalAmount: item.amount,
                currentAmount: liveAmt,
                effectOnReconciledBalance: discrepancyImpact,
                changedAt: (auditHit?.occurredAt ?? liveLine.updatedAt).toISOString(),
                changedBy: auditHit?.actorName ?? fallbackActor,
                details: `Cleared status (R) was removed from ${liveEntry.entryNo} after reconciliation.`,
              });
            } else if (liveDir !== origDir) {
              rowStatus = "DIRECTION_CHANGED";
              discrepancyImpact = round2(signedCashAmount(liveAmt, liveDir) - origSigned);
              discrepancies.push({
                id: `cleared-jl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: "DIRECTION_CHANGED",
                sourceType: "JOURNAL_LINE",
                transactionId: item.transactionId,
                journalEntryId: liveEntry.id,
                originalDate: displayDate,
                currentDate: liveDateStr,
                reference: displayRef,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: liveDir,
                originalAmount: item.amount,
                currentAmount: liveAmt,
                effectOnReconciledBalance: discrepancyImpact,
                changedAt: (auditHit?.occurredAt ?? liveEntry.updatedAt).toISOString(),
                changedBy: auditHit?.actorName ?? fallbackActor,
                details: `Transaction switched from ${origDir} to ${liveDir} after reconciliation.`,
              });
            } else if (Math.abs(liveAmt - item.amount) > 0.01) {
              rowStatus = "AMOUNT_CHANGED";
              discrepancyImpact = round2(signedCashAmount(liveAmt, liveDir) - origSigned);
              discrepancies.push({
                id: `cleared-jl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: "AMOUNT_CHANGED",
                sourceType: "JOURNAL_LINE",
                transactionId: item.transactionId,
                journalEntryId: liveEntry.id,
                originalDate: displayDate,
                currentDate: liveDateStr,
                reference: displayRef,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: liveDir,
                originalAmount: item.amount,
                currentAmount: liveAmt,
                effectOnReconciledBalance: discrepancyImpact,
                changedAt: (auditHit?.occurredAt ?? liveEntry.updatedAt).toISOString(),
                changedBy: auditHit?.actorName ?? fallbackActor,
                details: `Amount modified after reconciliation (reconciled ₹${item.amount.toFixed(2)}, now ₹${liveAmt.toFixed(2)}).`,
              });
            } else if (snapDateStr && liveDateStr !== snapDateStr) {
              rowStatus = "DATE_CHANGED";
              const outOfPeriod = liveEntry.date > recon.statementDate;
              discrepancyImpact = outOfPeriod ? round2(0 - origSigned) : 0;
              discrepancies.push({
                id: `cleared-jl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: "DATE_CHANGED",
                sourceType: "JOURNAL_LINE",
                transactionId: item.transactionId,
                journalEntryId: liveEntry.id,
                originalDate: snapDateStr,
                currentDate: liveDateStr,
                reference: displayRef,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: liveDir,
                originalAmount: item.amount,
                currentAmount: liveAmt,
                effectOnReconciledBalance: discrepancyImpact,
                changedAt: (auditHit?.occurredAt ?? liveEntry.updatedAt).toISOString(),
                changedBy: auditHit?.actorName ?? fallbackActor,
                details: outOfPeriod
                  ? `Transaction date moved from ${snapDateStr} to ${liveDateStr} (outside statement ending ${statementDateStr}).`
                  : `Transaction date changed from ${snapDateStr} to ${liveDateStr} after reconciliation.`,
              });
            } else if (
              reconciledAtDate &&
              liveEntry.updatedAt.getTime() > reconciledAtDate.getTime() + UPDATE_GRACE_MS
            ) {
              rowStatus = "MODIFIED";
              discrepancies.push({
                id: `cleared-jl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: "MODIFIED",
                sourceType: "JOURNAL_LINE",
                transactionId: item.transactionId,
                journalEntryId: liveEntry.id,
                originalDate: displayDate,
                currentDate: liveDateStr,
                reference: displayRef,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: liveDir,
                originalAmount: item.amount,
                currentAmount: liveAmt,
                effectOnReconciledBalance: 0,
                changedAt: (auditHit?.occurredAt ?? liveEntry.updatedAt).toISOString(),
                changedBy: auditHit?.actorName ?? fallbackActor,
                details: `Journal entry ${liveEntry.entryNo} was edited after reconciliation.`,
              });
            }
          }
        } else {
          // Original JournalLine row no longer exists (deleted OR recreated during edit!)
          const parentEntry = item.journalEntryId ? parentEntryMap.get(item.journalEntryId) : undefined;
          if (item.journalEntryId) accountedEntryIds.add(item.journalEntryId);

          const auditHit =
            (item.journalEntryId ? auditByEntryKey.get(`JournalEntry:${item.journalEntryId}`) : undefined) ||
            (item.reference ? auditByEntryKey.get(`NUM:${item.reference}`) : undefined);

          if (parentEntry && recon.bankAccount.accountId) {
            // Check if parent entry still has a replacement line on the same bank GL account
            const replacementLine = parentEntry.lines.find((l) => l.accountId === recon.bankAccount.accountId);
            if (parentEntry.status === "VOID") {
              rowStatus = "VOIDED";
              currentAmount = 0;
              currentDate = toIsoDate(parentEntry.date);
              discrepancyImpact = round2(0 - origSigned);
              if (recon.status === "RECONCILED") {
                discrepancies.push({
                  id: `cleared-jl-${item.id}`,
                  scope: "CLEARED_ITEM",
                  changeType: "VOIDED",
                  sourceType: "JOURNAL_LINE",
                  transactionId: item.transactionId,
                  journalEntryId: parentEntry.id,
                  originalDate: displayDate,
                  currentDate,
                  reference: displayRef || parentEntry.entryNo,
                  narration: displayNarration || parentEntry.narration,
                  originalDirection: origDir,
                  currentDirection: null,
                  originalAmount: item.amount,
                  currentAmount: 0,
                  effectOnReconciledBalance: discrepancyImpact,
                  changedAt: (auditHit?.occurredAt ?? parentEntry.updatedAt).toISOString(),
                  changedBy: auditHit?.actorName ?? formatActorName(parentEntry.postedBy || parentEntry.createdBy, userMap).name,
                  details: `Reconciled transaction ${parentEntry.entryNo} was voided/replaced after reconciliation.`,
                });
              }
            } else if (replacementLine) {
              const replDir: "DEPOSIT" | "PAYMENT" = Number(replacementLine.debit) > 0 ? "DEPOSIT" : "PAYMENT";
              const replAmt = replDir === "DEPOSIT" ? Number(replacementLine.debit) : Number(replacementLine.credit);
              const replDateStr = toIsoDate(parentEntry.date);
              const changedType: DiscrepancyChangeType =
                Math.abs(replAmt - item.amount) > 0.01
                  ? "AMOUNT_CHANGED"
                  : replDir !== origDir
                  ? "DIRECTION_CHANGED"
                  : "MODIFIED";
              rowStatus = changedType;
              currentAmount = replAmt;
              currentDate = replDateStr;
              currentDirection = replDir;
              discrepancyImpact = round2(signedCashAmount(replAmt, replDir) - origSigned);
              if (recon.status === "RECONCILED") {
                discrepancies.push({
                  id: `cleared-jl-${item.id}`,
                  scope: "CLEARED_ITEM",
                  changeType: changedType,
                  sourceType: "JOURNAL_LINE",
                  transactionId: item.transactionId,
                  journalEntryId: parentEntry.id,
                  originalDate: displayDate,
                  currentDate: replDateStr,
                  reference: displayRef || parentEntry.entryNo,
                  narration: displayNarration || parentEntry.narration,
                  originalDirection: origDir,
                  currentDirection: replDir,
                  originalAmount: item.amount,
                  currentAmount: replAmt,
                  effectOnReconciledBalance: discrepancyImpact,
                  changedAt: (auditHit?.occurredAt ?? parentEntry.updatedAt).toISOString(),
                  changedBy: auditHit?.actorName ?? formatActorName(parentEntry.postedBy || parentEntry.createdBy, userMap).name,
                  details: `Parent entry ${parentEntry.entryNo} was edited (lines recreated), clearing link was lost and values may have changed.`,
                });
              }
            } else {
              rowStatus = "DELETED";
              currentAmount = 0;
              currentDate = null;
              discrepancyImpact = round2(0 - origSigned);
              if (recon.status === "RECONCILED") {
                discrepancies.push({
                  id: `cleared-jl-${item.id}`,
                  scope: "CLEARED_ITEM",
                  changeType: "DELETED",
                  sourceType: "JOURNAL_LINE",
                  transactionId: item.transactionId,
                  journalEntryId: parentEntry.id,
                  originalDate: displayDate,
                  currentDate: null,
                  reference: displayRef || parentEntry.entryNo,
                  narration: displayNarration || parentEntry.narration,
                  originalDirection: origDir,
                  currentDirection: null,
                  originalAmount: item.amount,
                  currentAmount: 0,
                  effectOnReconciledBalance: discrepancyImpact,
                  changedAt: (auditHit?.occurredAt ?? parentEntry.updatedAt).toISOString(),
                  changedBy: auditHit?.actorName ?? formatActorName(parentEntry.postedBy || parentEntry.createdBy, userMap).name,
                  details: `Bank line removed from ${parentEntry.entryNo} after reconciliation.`,
                });
              }
            }
          } else {
            rowStatus = "DELETED";
            currentAmount = 0;
            currentDate = null;
            discrepancyImpact = round2(0 - origSigned);
            if (recon.status === "RECONCILED") {
              discrepancies.push({
                id: `cleared-jl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: "DELETED",
                sourceType: "JOURNAL_LINE",
                transactionId: item.transactionId,
                journalEntryId: item.journalEntryId ?? null,
                originalDate: displayDate,
                currentDate: null,
                reference: displayRef || `Journal Line #${item.transactionId}`,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: null,
                originalAmount: item.amount,
                currentAmount: 0,
                effectOnReconciledBalance: discrepancyImpact,
                changedAt: auditHit?.occurredAt ? auditHit.occurredAt.toISOString() : null,
                changedBy: auditHit?.actorName ?? null,
                details: `Reconciled transaction (${displayRef || `#${item.transactionId}`}) was deleted from the ledger after reconciliation.`,
              });
            }
          }
        }
      } else if (item.transactionType === "FEED_LINE") {
        const liveFeed = clearedFeedMap.get(item.transactionId);
        if (liveFeed) {
          displayDate = toIsoDate(item.txnDate) || toIsoDate(liveFeed.txnDate);
          displayRef = item.reference || liveFeed.reference || undefined;
          payeeOrParty = liveFeed.payeeHint || undefined;
          displayNarration = item.narration || liveFeed.descriptionRaw;

          const liveDir: "DEPOSIT" | "PAYMENT" = Number(liveFeed.credit) > 0 ? "DEPOSIT" : "PAYMENT";
          const liveAmt = liveDir === "DEPOSIT" ? Number(liveFeed.credit) : Number(liveFeed.debit);
          currentAmount = liveFeed.status === "EXCLUDED" ? 0 : liveAmt;
          currentDate = toIsoDate(liveFeed.txnDate);
          currentDirection = liveDir;

          if (recon.status === "RECONCILED") {
            if (liveFeed.status === "EXCLUDED") {
              rowStatus = "DELETED";
              discrepancyImpact = round2(0 - origSigned);
              discrepancies.push({
                id: `cleared-fl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: "DELETED",
                sourceType: "FEED_LINE",
                transactionId: item.transactionId,
                originalDate: displayDate,
                currentDate,
                reference: displayRef,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: liveDir,
                originalAmount: item.amount,
                currentAmount: 0,
                effectOnReconciledBalance: discrepancyImpact,
                changedAt: liveFeed.updatedAt.toISOString(),
                changedBy: null,
                details: `Bank feed transaction was excluded after reconciliation.`,
              });
            } else if (Math.abs(liveAmt - item.amount) > 0.01 || liveDir !== origDir) {
              rowStatus = Math.abs(liveAmt - item.amount) > 0.01 ? "AMOUNT_CHANGED" : "DIRECTION_CHANGED";
              discrepancyImpact = round2(signedCashAmount(liveAmt, liveDir) - origSigned);
              discrepancies.push({
                id: `cleared-fl-${item.id}`,
                scope: "CLEARED_ITEM",
                changeType: rowStatus,
                sourceType: "FEED_LINE",
                transactionId: item.transactionId,
                originalDate: displayDate,
                currentDate,
                reference: displayRef,
                narration: displayNarration,
                originalDirection: origDir,
                currentDirection: liveDir,
                originalAmount: item.amount,
                currentAmount: liveAmt,
                effectOnReconciledBalance: discrepancyImpact,
                changedAt: liveFeed.updatedAt.toISOString(),
                changedBy: null,
                details: `Bank feed transaction changed after reconciliation (reconciled ₹${item.amount.toFixed(2)}, now ₹${liveAmt.toFixed(2)}).`,
              });
            }
          }
        } else {
          rowStatus = "DELETED";
          currentAmount = 0;
          currentDate = null;
          discrepancyImpact = round2(0 - origSigned);
          if (recon.status === "RECONCILED") {
            discrepancies.push({
              id: `cleared-fl-${item.id}`,
              scope: "CLEARED_ITEM",
              changeType: "DELETED",
              sourceType: "FEED_LINE",
              transactionId: item.transactionId,
              originalDate: displayDate,
              currentDate: null,
              reference: displayRef,
              narration: displayNarration,
              originalDirection: origDir,
              currentDirection: null,
              originalAmount: item.amount,
              currentAmount: 0,
              effectOnReconciledBalance: discrepancyImpact,
              changedAt: null,
              changedBy: null,
              details: `Cleared bank feed item #${item.transactionId} was deleted after reconciliation.`,
            });
          }
        }
      }

      const reportTxn: ReconciliationReportTransaction = {
        id: item.id,
        sourceType: item.transactionType === "FEED_LINE" ? "FEED_LINE" : "JOURNAL_LINE",
        transactionId: item.transactionId,
        journalEntryId: item.journalEntryId ?? null,
        date: displayDate,
        reference: displayRef,
        payeeOrParty,
        narration: displayNarration,
        amount: item.amount,
        direction: origDir,
        clearedAt: item.clearedAt.toISOString(),
        status: rowStatus,
        currentAmount,
        currentDate,
        currentDirection,
        discrepancyImpact,
      };

      if (origDir === "DEPOSIT") clearedDeposits.push(reportTxn);
      else clearedPayments.push(reportTxn);
    }

    // 2. Uncleared Transactions as of Statement Ending Date + Retroactive Period Changes
    const clearedItemKeySet = new Set(recon.items.map((i) => `${i.transactionType}:${i.transactionId}`));
    const unclearedDeposits: ReconciliationReportTransaction[] = [];
    const unclearedPayments: ReconciliationReportTransaction[] = [];
    let registerDeltaUpToStatement = 0;

    for (const jl of allBankGlLinesUpToStmt) {
      const entry = jl.entry;
      const isDirDeposit = Number(jl.debit) > 0;
      const amt = isDirDeposit ? Number(jl.debit) : Number(jl.credit);
      const dir: "DEPOSIT" | "PAYMENT" = isDirDeposit ? "DEPOSIT" : "PAYMENT";

      if (entry.status !== "VOID") {
        registerDeltaUpToStatement += signedCashAmount(amt, dir);
      }

      // Check for retroactive changes/voids/backdated postings in the reconciled period
      if (
        recon.status === "RECONCILED" &&
        reconciledAtDate &&
        !accountedEntryIds.has(entry.id) &&
        entry.id !== recon.autoAdjustmentJournalId
      ) {
        const entryAfterPeriodStart =
          !previousRecon || entry.date > previousRecon.statementDate;

        if (entryAfterPeriodStart) {
          const updatedAfter = entry.updatedAt.getTime() > reconciledAtDate.getTime() + UPDATE_GRACE_MS;
          const createdAfter = entry.createdAt.getTime() > reconciledAtDate.getTime() + UPDATE_GRACE_MS;

          if (updatedAfter || createdAfter) {
            accountedEntryIds.add(entry.id);
            const changeType: DiscrepancyChangeType =
              entry.status === "VOID"
                ? "VOIDED_IN_PERIOD"
                : createdAfter
                ? "BACKDATED_ADDED"
                : "MODIFIED_IN_PERIOD";
            const auditHit =
              auditByEntryKey.get(`JournalEntry:${entry.id}`) ||
              auditByEntryKey.get(`NUM:${entry.entryNo}`);
            const fallbackActor = formatActorName(entry.postedBy || entry.createdBy, userMap).name;

            discrepancies.push({
              id: `period-je-${entry.id}`,
              scope: "PERIOD_ACTIVITY",
              changeType,
              sourceType: "JOURNAL_ENTRY",
              transactionId: jl.id,
              journalEntryId: entry.id,
              originalDate: toIsoDate(entry.date),
              currentDate: toIsoDate(entry.date),
              reference: entry.entryNo,
              narration: jl.narration || entry.narration,
              originalDirection: dir,
              currentDirection: entry.status === "VOID" ? null : dir,
              originalAmount: changeType === "BACKDATED_ADDED" ? 0 : amt,
              currentAmount: entry.status === "VOID" ? 0 : amt,
              effectOnReconciledBalance: 0,
              changedAt: (auditHit?.occurredAt ?? entry.updatedAt).toISOString(),
              changedBy: auditHit?.actorName ?? fallbackActor,
              details:
                changeType === "VOIDED_IN_PERIOD"
                  ? `Entry ${entry.entryNo} dated inside statement period was voided after reconciliation.`
                  : changeType === "BACKDATED_ADDED"
                  ? `New transaction ${entry.entryNo} was backdated into this reconciled statement period after reconciliation.`
                  : `Uncleared entry ${entry.entryNo} inside this statement period was edited after reconciliation.`,
            });
          }
        }
      }

      // Skip if VOID, part of this reconciliation, or cleared in an earlier reconciliation
      if (entry.status === "VOID") continue;
      if (clearedItemKeySet.has(`JOURNAL_LINE:${jl.id}`)) continue;
      if (jl.reconciliationId && priorReconIds.has(jl.reconciliationId)) continue;
      if (jl.reconciliationId === recon.id) continue;

      const txRow: ReconciliationReportTransaction = {
        id: jl.id,
        sourceType: "JOURNAL_LINE",
        transactionId: jl.id,
        journalEntryId: entry.id,
        date: toIsoDate(entry.date),
        reference: entry.entryNo,
        narration: jl.narration || entry.narration,
        amount: amt,
        direction: dir,
        status: "UNCLEARED",
      };

      if (dir === "DEPOSIT") unclearedDeposits.push(txRow);
      else unclearedPayments.push(txRow);
    }

    for (const fl of allFeedLinesUpToStmt) {
      if (fl.linkedTransactionType === "JOURNAL" || fl.linkedTransactionType === "EXPENSE") continue;
      if (clearedItemKeySet.has(`FEED_LINE:${fl.id}`)) continue;

      const isDirDeposit = Number(fl.credit) > 0;
      const amt = isDirDeposit ? Number(fl.credit) : Number(fl.debit);
      const dir: "DEPOSIT" | "PAYMENT" = isDirDeposit ? "DEPOSIT" : "PAYMENT";

      const txRow: ReconciliationReportTransaction = {
        id: fl.id,
        sourceType: "FEED_LINE",
        transactionId: fl.id,
        date: toIsoDate(fl.txnDate),
        reference: fl.reference || undefined,
        payeeOrParty: fl.payeeHint || undefined,
        narration: fl.descriptionRaw,
        amount: amt,
        direction: dir,
        status: "UNCLEARED",
      };

      if (dir === "DEPOSIT") unclearedDeposits.push(txRow);
      else unclearedPayments.push(txRow);
    }

    // Sort cleared items chronologically
    clearedDeposits.sort((a, b) => a.date.localeCompare(b.date));
    clearedPayments.sort((a, b) => a.date.localeCompare(b.date));

    const unclearedDepositsAmount = round2(unclearedDeposits.reduce((s, x) => s + x.amount, 0));
    const unclearedPaymentsAmount = round2(unclearedPayments.reduce((s, x) => s + x.amount, 0));
    const clearedDiscrepancies = discrepancies.filter((d) => d.scope === "CLEARED_ITEM");
    const totalDiscrepancyImpact = round2(
      clearedDiscrepancies.reduce((s, d) => s + d.effectOnReconciledBalance, 0)
    );
    const registerEndingBalanceAsOfStatementDate = round2(
      Number(recon.bankAccount.openingBalance || 0) + registerDeltaUpToStatement
    );

    return {
      reconciliation: {
        id: recon.id,
        status: recon.status as "IN_PROGRESS" | "RECONCILED" | "UNDONE",
        statementDate: statementDateStr,
        reconciledPeriodStart: previousRecon ? toIsoDate(previousRecon.statementDate) : null,
        reconciledAt: recon.reconciledAt ? recon.reconciledAt.toISOString() : null,
        reconciledBy: recon.reconciledBy,
        reconciledByName: reconActor.name,
        reconciledByEmail: reconActor.email,
        beginningBalance: round2(recon.beginningBalance),
        endingBalance: round2(recon.endingBalance),
        clearedBalance: round2(recon.clearedBalance),
        difference: round2(recon.difference),
        clearedDepositsCount: recon.clearedDepositsCount,
        clearedDepositsAmount: round2(recon.clearedDepositsAmount),
        clearedPaymentsCount: recon.clearedPaymentsCount,
        clearedPaymentsAmount: round2(recon.clearedPaymentsAmount),
        autoAdjustmentAmount: round2(recon.autoAdjustmentAmount),
        autoAdjustmentJournalId: recon.autoAdjustmentJournalId,
        autoAdjustmentEntryNo: autoAdjustEntry?.entryNo ?? null,
        notes: recon.notes,
        bankAccount: {
          id: recon.bankAccount.id,
          bankName: recon.bankAccount.bankName,
          accountName: recon.bankAccount.accountName,
          accountNoMasked: recon.bankAccount.accountNoMasked,
          glAccountId: glAccount?.id ?? recon.bankAccount.accountId ?? null,
          glAccountCode: glAccount?.code ?? null,
          glAccountName: glAccount?.name ?? null,
          openingBalance: round2(recon.bankAccount.openingBalance),
        },
      },
      summary: {
        beginningBalance: round2(recon.beginningBalance),
        clearedDepositsCount: recon.clearedDepositsCount,
        clearedDepositsAmount: round2(recon.clearedDepositsAmount),
        clearedPaymentsCount: recon.clearedPaymentsCount,
        clearedPaymentsAmount: round2(recon.clearedPaymentsAmount),
        clearedBalance: round2(recon.clearedBalance),
        statementEndingBalance: round2(recon.endingBalance),
        difference: round2(recon.difference),
        autoAdjustmentAmount: round2(recon.autoAdjustmentAmount),
        unclearedDepositsCount: unclearedDeposits.length,
        unclearedDepositsAmount,
        unclearedPaymentsCount: unclearedPayments.length,
        unclearedPaymentsAmount,
        registerEndingBalanceAsOfStatementDate,
        discrepancyCount: discrepancies.length,
        clearedDiscrepancyCount: clearedDiscrepancies.length,
        totalDiscrepancyImpact,
        currentReconciledBalanceAfterChanges: round2(recon.clearedBalance + totalDiscrepancyImpact),
      },
      clearedDeposits,
      clearedPayments,
      unclearedDeposits,
      unclearedPayments,
      discrepancies,
    };
  }

  /**
   * Undoes a reconciliation (latest first)
   */
  static async undo(companyId: number, reconciliationId: number, actor: string) {
    return prisma.$transaction(async (tx) => {
      const recon = await tx.reconciliation.findFirst({
        where: { id: reconciliationId, companyId, status: "RECONCILED" },
      });
      if (!recon) throw new Error("Reconciliation not found or not in RECONCILED status");

      const laterRecon = await tx.reconciliation.findFirst({
        where: {
          companyId,
          bankAccountId: recon.bankAccountId,
          status: "RECONCILED",
          statementDate: { gt: recon.statementDate },
        },
      });

      if (laterRecon) {
        throw new Error(
          `Cannot undo statement dated ${recon.statementDate.toISOString().slice(0, 10)}. You must undo the latest reconciliation dated ${laterRecon.statementDate.toISOString().slice(0, 10)} first.`
        );
      }

      await tx.journalLine.updateMany({
        where: { reconciliationId: recon.id },
        data: {
          reconciliationId: null,
          clearedAt: null,
        },
      });

      if (recon.autoAdjustmentJournalId) {
        await tx.journalEntry.deleteMany({
          where: { id: recon.autoAdjustmentJournalId, companyId },
        });
      }

      await tx.reconciliation.update({
        where: { id: recon.id },
        data: {
          status: "UNDONE",
          notes: `Undone by ${actor} on ${new Date().toISOString()}`,
        },
      });

      return { undone: true };
    });
  }
}
