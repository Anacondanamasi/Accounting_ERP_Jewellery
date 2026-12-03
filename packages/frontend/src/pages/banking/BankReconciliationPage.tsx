import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  CheckCircle2,
  AlertCircle,
  History,
  Calendar,
  Check,
  FileText,
  Undo2,
  RefreshCw,
  Search,
  ArrowRight,
  ShieldAlert,
  ChevronRight,
  Printer,
  Sparkles,
} from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { formatCurrency, formatDate } from "@/lib/formatters";
import {
  bankingService,
  type BankAccount,
  type ReconciliationHistoryRow,
  type ReconciliationReportData,
  type ReconciliationReportTransaction,
  type DiscrepancyChangeType,
  type ReconcileSessionData,
  type ReconcileBookItem,
} from "@/services/bankingService";
import { BankingTabs } from "./BankingTabs";

export const BankReconciliationPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [accountId, setAccountId] = useState<number>(Number(searchParams.get("accountId") || 1));
  const [activeView, setActiveView] = useState<"WORKSPACE" | "HISTORY">("WORKSPACE");

  // Reconcile Setup Form State
  const [statementDate, setStatementDate] = useState(() => {
    // Default to last day of previous month
    const now = new Date();
    const lastDayPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0);
    return lastDayPrevMonth.toISOString().slice(0, 10);
  });
  const [endingBalanceInput, setEndingBalanceInput] = useState<string>("0");

  // Active Session State
  const [session, setSession] = useState<ReconcileSessionData | null>(null);
  const [clearedItemKeys, setClearedItemKeys] = useState<Set<string>>(new Set());
  const [itemTab, setItemTab] = useState<"ALL" | "PAYMENTS" | "DEPOSITS">("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Modals & Report Filters
  const [showDiscrepancyModal, setShowDiscrepancyModal] = useState(false);
  const [selectedReportRow, setSelectedReportRow] = useState<ReconciliationHistoryRow | null>(null);
  const [reportSectionTab, setReportSectionTab] = useState<
    "ALL" | "DISCREPANCIES" | "CLEARED_DEPOSITS" | "CLEARED_PAYMENTS" | "UNCLEARED"
  >("ALL");
  const [reportSearchQuery, setReportSearchQuery] = useState("");

  // Accounts list query
  const { data: accounts = [], isLoading: accountsLoading } = useQuery({
    queryKey: ["bank-accounts-list"],
    queryFn: () => bankingService.listAccounts(),
  });

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) || accounts[0],
    [accounts, accountId]
  );

  useEffect(() => {
    if (selectedAccount && Number(selectedAccount.id) !== accountId) {
      setAccountId(Number(selectedAccount.id));
    }
  }, [selectedAccount, accountId]);

  // Reconciliation History Query
  const {
    data: history = [],
    isLoading: historyLoading,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: ["reconciliation-history", accountId],
    queryFn: () => bankingService.getReconciliationHistory(accountId),
    enabled: Boolean(accountId),
  });

  // Full QBO-Style Reconciliation Report Query
  const {
    data: reportData,
    isLoading: reportLoading,
    isError: reportError,
    refetch: refetchReport,
  } = useQuery({
    queryKey: ["reconciliation-report", accountId, selectedReportRow?.id],
    queryFn: () => bankingService.getReconciliationReport(accountId, selectedReportRow!.id),
    enabled: Boolean(accountId && selectedReportRow?.id),
  });

  const escapeHtml = (value: unknown) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const getChangeLabel = (changeType: DiscrepancyChangeType) => {
    const labels: Record<DiscrepancyChangeType, { label: string; cls: string }> = {
      DELETED: { label: "Deleted", cls: "bg-red-100 text-red-800 border-red-200" },
      VOIDED: { label: "Voided / Reversed", cls: "bg-red-100 text-red-800 border-red-200" },
      DIRECTION_CHANGED: { label: "Dr/Cr Swapped", cls: "bg-red-100 text-red-800 border-red-200" },
      AMOUNT_CHANGED: { label: "Amount Changed", cls: "bg-amber-100 text-amber-800 border-amber-200" },
      DATE_CHANGED: { label: "Date Changed", cls: "bg-amber-100 text-amber-800 border-amber-200" },
      UNRECONCILED: { label: "Unreconciled", cls: "bg-amber-100 text-amber-800 border-amber-200" },
      MODIFIED: { label: "Modified", cls: "bg-amber-100 text-amber-800 border-amber-200" },
      VOIDED_IN_PERIOD: { label: "Voided in Period", cls: "bg-red-100 text-red-800 border-red-200" },
      BACKDATED_ADDED: { label: "Backdated Entry", cls: "bg-blue-100 text-blue-800 border-blue-200" },
      MODIFIED_IN_PERIOD: { label: "Edited in Period", cls: "bg-slate-100 text-slate-700 border-slate-200" },
    };
    return labels[changeType] || { label: changeType, cls: "bg-slate-100 text-slate-700 border-slate-200" };
  };

  const handlePrintReport = (report: ReconciliationReportData) => {
    const win = window.open("", "_blank", "width=1024,height=768");
    if (!win) {
      window.print();
      return;
    }

    const renderTxnRows = (rows: ReconciliationReportTransaction[], emptyMsg: string) => {
      if (rows.length === 0) {
        return `<tr><td colspan="5" style="text-align:center;color:#64748b;padding:10px;">${escapeHtml(emptyMsg)}</td></tr>`;
      }
      return rows
        .map(
          (r) => `
          <tr>
            <td>${escapeHtml(formatDate(r.date))}</td>
            <td>${escapeHtml(r.reference || r.sourceType)}</td>
            <td>${escapeHtml(r.payeeOrParty || "—")}</td>
            <td>${escapeHtml(r.narration)}${
            r.status !== "CLEARED" && r.status !== "UNCLEARED"
              ? ` <span style="color:#b91c1c;font-weight:600;">[${escapeHtml(r.status)}]</span>`
              : ""
          }</td>
            <td style="text-align:right;font-family:monospace;">${escapeHtml(formatCurrency(r.amount))}</td>
          </tr>`
        )
        .join("");
    };

    const discrepanciesHtml =
      report.discrepancies.length > 0
        ? `
        <div class="section">
          <h3 style="color:#b91c1c;">Changes &amp; Discrepancies Since Reconciliation (${report.discrepancies.length})</h3>
          <p class="note">Transactions modified, voided, unreconciled, backdated, or deleted after reconciliation on ${escapeHtml(
            formatDate(report.reconciliation.reconciledAt || report.reconciliation.statementDate)
          )}:</p>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Change</th>
                <th>Ref / Details</th>
                <th class="num">Reconciled Amt</th>
                <th class="num">Current Amt</th>
                <th class="num">Balance Effect</th>
                <th>Changed By / When</th>
              </tr>
            </thead>
            <tbody>
              ${report.discrepancies
                .map(
                  (d) => `
                <tr>
                  <td>${escapeHtml(d.originalDate ? formatDate(d.originalDate) : "—")}${
                    d.currentDate && d.currentDate !== d.originalDate ? `<br/><small>Now: ${escapeHtml(formatDate(d.currentDate))}</small>` : ""
                  }</td>
                  <td><strong>${escapeHtml(getChangeLabel(d.changeType).label)}</strong></td>
                  <td>${escapeHtml(d.reference || "—")} — ${escapeHtml(d.narration)}<br/><small>${escapeHtml(d.details)}</small></td>
                  <td class="num">${escapeHtml(formatCurrency(d.originalAmount))}</td>
                  <td class="num">${escapeHtml(formatCurrency(d.currentAmount))}</td>
                  <td class="num" style="color:${d.effectOnReconciledBalance < 0 ? "#b91c1c" : d.effectOnReconciledBalance > 0 ? "#047857" : "#475569"};font-weight:700;">
                    ${d.effectOnReconciledBalance > 0 ? "+" : ""}${escapeHtml(formatCurrency(d.effectOnReconciledBalance))}
                  </td>
                  <td>${escapeHtml(d.changedBy || "Unknown")}${d.changedAt ? `<br/><small>${escapeHtml(formatDate(d.changedAt))}</small>` : ""}</td>
                </tr>`
                )
                .join("")}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="5"><strong>Net Effect on Reconciled Balance</strong></td>
                <td class="num"><strong>${report.summary.totalDiscrepancyImpact > 0 ? "+" : ""}${escapeHtml(
                  formatCurrency(report.summary.totalDiscrepancyImpact)
                )}</strong></td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>`
        : "";

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Reconciliation Report - ${escapeHtml(report.reconciliation.bankAccount.bankName)} - ${escapeHtml(
      formatDate(report.reconciliation.statementDate)
    )}</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; margin: 18px 0 8px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
    .meta { color: #475569; margin-bottom: 16px; line-height: 1.5; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }
    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 12px; background: #f8fafc; }
    .kv { display: flex; justify-content: space-between; padding: 3px 0; }
    .kv.total { border-top: 1px solid #94a3b8; margin-top: 6px; padding-top: 6px; font-weight: 700; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11px; }
    th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; text-transform: uppercase; font-size: 10px; }
    .num { text-align: right; font-family: monospace; white-space: nowrap; }
    .note { color: #475569; font-size: 11px; margin: 0 0 8px; }
    .section { page-break-inside: avoid; margin-bottom: 12px; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <h1>Reconciliation Report</h1>
  <div class="meta">
    <div><strong>Account:</strong> ${escapeHtml(report.reconciliation.bankAccount.bankName)}${
      report.reconciliation.bankAccount.accountName ? ` - ${escapeHtml(report.reconciliation.bankAccount.accountName)}` : ""
    }${report.reconciliation.bankAccount.glAccountCode ? ` (${escapeHtml(report.reconciliation.bankAccount.glAccountCode)} - ${escapeHtml(report.reconciliation.bankAccount.glAccountName)})` : ""}</div>
    <div><strong>Statement Ending Date:</strong> ${escapeHtml(formatDate(report.reconciliation.statementDate))} | <strong>Status:</strong> ${escapeHtml(
      report.reconciliation.status
    )}</div>
    <div><strong>Reconciled On:</strong> ${escapeHtml(
      formatDate(report.reconciliation.reconciledAt || report.reconciliation.statementDate)
    )}${report.reconciliation.reconciledByName ? ` by ${escapeHtml(report.reconciliation.reconciledByName)}` : ""}</div>
  </div>

  <div class="grid">
    <div class="card">
      <strong style="display:block;margin-bottom:6px;text-transform:uppercase;font-size:11px;">Statement Summary</strong>
      <div class="kv"><span>Beginning Balance</span><span>${escapeHtml(formatCurrency(report.summary.beginningBalance))}</span></div>
      <div class="kv"><span>Cleared Deposits &amp; Credits (${report.summary.clearedDepositsCount})</span><span>+${escapeHtml(
      formatCurrency(report.summary.clearedDepositsAmount)
    )}</span></div>
      <div class="kv"><span>Cleared Checks &amp; Payments (${report.summary.clearedPaymentsCount})</span><span>-${escapeHtml(
      formatCurrency(report.summary.clearedPaymentsAmount)
    )}</span></div>
      <div class="kv total"><span>Cleared Balance</span><span>${escapeHtml(formatCurrency(report.summary.clearedBalance))}</span></div>
      <div class="kv total"><span>Statement Ending Balance</span><span>${escapeHtml(formatCurrency(report.summary.statementEndingBalance))}</span></div>
      ${
        Math.abs(report.summary.autoAdjustmentAmount) > 0.01
          ? `<div class="kv" style="color:#6b21a8;"><span>Auto-Adjustment (${escapeHtml(
              report.reconciliation.autoAdjustmentEntryNo || "REC"
            )})</span><span>${escapeHtml(formatCurrency(report.summary.autoAdjustmentAmount))}</span></div>`
          : ""
      }
    </div>
    <div class="card">
      <strong style="display:block;margin-bottom:6px;text-transform:uppercase;font-size:11px;">Register Summary (as of Statement Date)</strong>
      <div class="kv"><span>Cleared Balance</span><span>${escapeHtml(formatCurrency(report.summary.clearedBalance))}</span></div>
      <div class="kv"><span>Uncleared Deposits in Transit (${report.summary.unclearedDepositsCount})</span><span>+${escapeHtml(
      formatCurrency(report.summary.unclearedDepositsAmount)
    )}</span></div>
      <div class="kv"><span>Uncleared Checks &amp; Payments (${report.summary.unclearedPaymentsCount})</span><span>-${escapeHtml(
      formatCurrency(report.summary.unclearedPaymentsAmount)
    )}</span></div>
      <div class="kv total"><span>Register Balance as of ${escapeHtml(formatDate(report.reconciliation.statementDate))}</span><span>${escapeHtml(
      formatCurrency(report.summary.registerEndingBalanceAsOfStatementDate)
    )}</span></div>
    </div>
  </div>

  ${discrepanciesHtml}

  <div class="section">
    <h3>Cleared Deposits and Other Credits (${report.clearedDeposits.length}) — ${escapeHtml(
      formatCurrency(report.summary.clearedDepositsAmount)
    )}</h3>
    <table>
      <thead><tr><th>Date</th><th>Ref / Type</th><th>Payee / Party</th><th>Narration</th><th class="num">Amount</th></tr></thead>
      <tbody>${renderTxnRows(report.clearedDeposits, "No cleared deposits")}</tbody>
    </table>
  </div>

  <div class="section">
    <h3>Cleared Checks and Payments (${report.clearedPayments.length}) — ${escapeHtml(
      formatCurrency(report.summary.clearedPaymentsAmount)
    )}</h3>
    <table>
      <thead><tr><th>Date</th><th>Ref / Type</th><th>Payee / Party</th><th>Narration</th><th class="num">Amount</th></tr></thead>
      <tbody>${renderTxnRows(report.clearedPayments, "No cleared payments")}</tbody>
    </table>
  </div>

  <div class="section">
    <h3>Uncleared Transactions as of ${escapeHtml(formatDate(report.reconciliation.statementDate))} (${
      report.unclearedDeposits.length + report.unclearedPayments.length
    })</h3>
    <table>
      <thead><tr><th>Date</th><th>Ref / Type</th><th>Direction</th><th>Narration</th><th class="num">Amount</th></tr></thead>
      <tbody>
        ${
          report.unclearedDeposits.length + report.unclearedPayments.length === 0
            ? `<tr><td colspan="5" style="text-align:center;color:#64748b;padding:10px;">No uncleared transactions as of statement date</td></tr>`
            : [...report.unclearedDeposits, ...report.unclearedPayments]
                .sort((a, b) => a.date.localeCompare(b.date))
                .map(
                  (r) => `
                  <tr>
                    <td>${escapeHtml(formatDate(r.date))}</td>
                    <td>${escapeHtml(r.reference || r.sourceType)}</td>
                    <td>${r.direction === "DEPOSIT" ? "Deposit (+)" : "Payment (-)"}</td>
                    <td>${escapeHtml(r.narration)}</td>
                    <td class="num">${escapeHtml(formatCurrency(r.amount))}</td>
                  </tr>`
                )
                .join("")
        }
      </tbody>
    </table>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  // Calculate default beginning balance from previous reconciled session or account opening balance
  const previousReconciled = useMemo(
    () => history.find((h) => h.status === "RECONCILED"),
    [history]
  );
  const suggestedBeginningBalance = useMemo(() => {
    if (previousReconciled) return Number(previousReconciled.endingBalance);
    return selectedAccount ? Number(selectedAccount.bankBalance || selectedAccount.bookBalance || 0) : 0;
  }, [previousReconciled, selectedAccount]);

  // Start / Resume session mutation
  const startSessionMutation = useMutation({
    mutationFn: () =>
      bankingService.startReconciliation(accountId, {
        statementDate,
        endingBalance: parseFloat(endingBalanceInput) || 0,
      }),
    onSuccess: (data) => {
      setSession(data);
      // Initialize cleared set from backend items
      const initialSet = new Set<string>();
      for (const d of data.deposits) {
        if (d.isCleared) initialSet.add(`${d.sourceType}:${d.id}`);
      }
      for (const p of data.payments) {
        if (p.isCleared) initialSet.add(`${p.sourceType}:${p.id}`);
      }
      setClearedItemKeys(initialSet);
      toast.success("Reconciliation workspace ready");
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || "Failed to start reconciliation");
    },
  });

  // Toggle single item cleared state
  const handleToggleItem = (sourceType: string, id: number) => {
    const key = `${sourceType}:${id}`;
    const next = new Set(clearedItemKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setClearedItemKeys(next);
  };

  // Bulk toggle visible items
  const handleBulkToggle = (items: ReconcileBookItem[], check: boolean) => {
    const next = new Set(clearedItemKeys);
    for (const item of items) {
      const key = `${item.sourceType}:${item.id}`;
      if (check) next.add(key);
      else next.delete(key);
    }
    setClearedItemKeys(next);
  };

  // Live recalculation of cleared balances
  const allDeposits = session?.deposits || [];
  const allPayments = session?.payments || [];

  const clearedDeposits = useMemo(
    () => allDeposits.filter((d) => clearedItemKeys.has(`${d.sourceType}:${d.id}`)),
    [allDeposits, clearedItemKeys]
  );
  const clearedPayments = useMemo(
    () => allPayments.filter((p) => clearedItemKeys.has(`${p.sourceType}:${p.id}`)),
    [allPayments, clearedItemKeys]
  );

  const clearedDepositsSum = useMemo(
    () => clearedDeposits.reduce((acc, d) => acc + d.amount, 0),
    [clearedDeposits]
  );
  const clearedPaymentsSum = useMemo(
    () => clearedPayments.reduce((acc, p) => acc + p.amount, 0),
    [clearedPayments]
  );

  const liveBeginningBalance = session ? session.beginningBalance : suggestedBeginningBalance;
  const liveEndingBalance = session ? session.endingBalance : (parseFloat(endingBalanceInput) || 0);

  const liveClearedBalance = useMemo(
    () => liveBeginningBalance + clearedDepositsSum - clearedPaymentsSum,
    [liveBeginningBalance, clearedDepositsSum, clearedPaymentsSum]
  );

  const liveDifference = useMemo(
    () => Math.round((liveEndingBalance - liveClearedBalance) * 100) / 100,
    [liveEndingBalance, liveClearedBalance]
  );

  const isDifferenceZero = Math.abs(liveDifference) < 0.01;

  // Persist cleared items helper
  const saveClearedItemsPayload = () => {
    if (!session) return [];
    const items: Array<{ sourceType: string; id: number; amount: number; direction: string }> = [];
    for (const d of allDeposits) {
      if (clearedItemKeys.has(`${d.sourceType}:${d.id}`)) {
        items.push({ sourceType: d.sourceType, id: d.id, amount: d.amount, direction: "DEPOSIT" });
      }
    }
    for (const p of allPayments) {
      if (clearedItemKeys.has(`${p.sourceType}:${p.id}`)) {
        items.push({ sourceType: p.sourceType, id: p.id, amount: p.amount, direction: "PAYMENT" });
      }
    }
    return items;
  };

  // Save for later mutation
  const saveForLaterMutation = useMutation({
    mutationFn: () => {
      if (!session) throw new Error("No active session");
      return bankingService.updateReconciliationItems(accountId, session.reconciliationId, saveClearedItemsPayload());
    },
    onSuccess: () => {
      toast.success("Progress saved. You can resume at any time.");
      queryClient.invalidateQueries({ queryKey: ["reconciliation-history", accountId] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || "Failed to save progress");
    },
  });

  // Finish reconciliation mutation
  const finishMutation = useMutation({
    mutationFn: (autoAdjust: boolean) => {
      if (!session) throw new Error("No active session");
      return bankingService.finishReconciliation(accountId, session.reconciliationId, autoAdjust);
    },
    onSuccess: () => {
      toast.success("Reconciliation successfully completed and locked!");
      setShowDiscrepancyModal(false);
      setSession(null);
      void refetchHistory();
      setActiveView("HISTORY");
      queryClient.invalidateQueries({ queryKey: ["bank-feed", accountId] });
      queryClient.invalidateQueries({ queryKey: ["reconciliation-history", accountId] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || "Failed to finalize reconciliation");
    },
  });

  // Undo reconciliation mutation
  const undoMutation = useMutation({
    mutationFn: (reconId: number) => bankingService.undoReconciliation(accountId, reconId),
    onSuccess: () => {
      toast.success("Reconciliation undone. Associated records have been unlocked.");
      void refetchHistory();
      queryClient.invalidateQueries({ queryKey: ["bank-feed", accountId] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || "Cannot undo reconciliation");
    },
  });

  // Filtered lists for table
  const filteredDeposits = useMemo(() => {
    if (!searchQuery) return allDeposits;
    const q = searchQuery.toLowerCase();
    return allDeposits.filter(
      (d) =>
        d.narration.toLowerCase().includes(q) ||
        (d.reference && d.reference.toLowerCase().includes(q)) ||
        (d.payeeOrParty && d.payeeOrParty.toLowerCase().includes(q)) ||
        d.amount.toString().includes(q)
    );
  }, [allDeposits, searchQuery]);

  const filteredPayments = useMemo(() => {
    if (!searchQuery) return allPayments;
    const q = searchQuery.toLowerCase();
    return allPayments.filter(
      (p) =>
        p.narration.toLowerCase().includes(q) ||
        (p.reference && p.reference.toLowerCase().includes(q)) ||
        (p.payeeOrParty && p.payeeOrParty.toLowerCase().includes(q)) ||
        p.amount.toString().includes(q)
    );
  }, [allPayments, searchQuery]);

  const displayItems = useMemo(() => {
    if (itemTab === "PAYMENTS") return filteredPayments;
    if (itemTab === "DEPOSITS") return filteredDeposits;
    return [...filteredPayments, ...filteredDeposits].sort((a, b) => (a.date > b.date ? -1 : 1));
  }, [itemTab, filteredPayments, filteredDeposits]);

  const allVisibleCleared = useMemo(() => {
    if (displayItems.length === 0) return false;
    return displayItems.every((item) => clearedItemKeys.has(`${item.sourceType}:${item.id}`));
  }, [displayItems, clearedItemKeys]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reconcile"
        subtitle="Reconcile bank accounts against your official monthly statements"
        actions={
          <div className="flex items-center gap-2">
            <select
              className="h-9 w-64 rounded-btn border border-border bg-white px-3 text-sm font-semibold text-charcoal focus:border-gold outline-none"
              value={accountId.toString()}
              onChange={(e) => {
                const newId = Number(e.target.value);
                setAccountId(newId);
                setSearchParams({ accountId: newId.toString() });
                setSession(null);
              }}
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.bankName} - {acc.accountName || acc.accountNoMasked}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void refetchHistory();
              }}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        }
      />

      <BankingTabs />

      {/* Sub Navigation Views: Workspace vs History */}
      <div className="flex border-b border-border">
        <button
          className={`flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition-colors ${
            activeView === "WORKSPACE"
              ? "border-sapphire text-sapphire"
              : "border-transparent text-muted hover:text-charcoal"
          }`}
          onClick={() => setActiveView("WORKSPACE")}
        >
          <Sparkles className="h-4 w-4" />
          Reconciliation Workspace
          {session && (
            <span className="ml-1 rounded-full bg-sapphire/10 px-2 py-0.5 text-xs text-sapphire font-bold">
              In Progress
            </span>
          )}
        </button>
        <button
          className={`flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition-colors ${
            activeView === "HISTORY"
              ? "border-sapphire text-sapphire"
              : "border-transparent text-muted hover:text-charcoal"
          }`}
          onClick={() => setActiveView("HISTORY")}
        >
          <History className="h-4 w-4" />
          History & Reports
          <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-charcoal">
            {history.length}
          </span>
        </button>
      </div>

      {/* ================= WORKSPACE VIEW ================= */}
      {activeView === "WORKSPACE" && (
        <div className="space-y-4">
          {!session ? (
            /* STEP 1: STATEMENT SETUP CARD */
            <div className="mx-auto max-w-3xl rounded-card border border-border bg-card p-6 shadow-card">
              <div className="mb-6 border-b border-border pb-4">
                <h2 className="text-xl font-bold text-charcoal">Reconcile an account</h2>
                <p className="text-sm text-muted">
                  Open your bank statement and enter the statement ending date and ending balance below.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-xs font-semibold text-muted uppercase mb-1">
                    Bank Account
                  </label>
                  <div className="rounded-input border border-border bg-slate-50 p-2.5 text-sm font-medium text-charcoal">
                    {selectedAccount?.bankName} - {selectedAccount?.accountName || selectedAccount?.accountNoMasked}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted uppercase mb-1">
                    Beginning Balance
                  </label>
                  <div className="rounded-input border border-border bg-slate-50 p-2.5 text-sm font-semibold text-charcoal">
                    {formatCurrency(suggestedBeginningBalance)}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {previousReconciled
                      ? `Matches previous reconciled ending balance (${formatDate(previousReconciled.statementDate)})`
                      : "Matches bank account opening balance"}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted uppercase mb-1">
                    Statement Ending Date <span className="text-crimson">*</span>
                  </label>
                  <Input
                    type="date"
                    value={statementDate}
                    onChange={(e) => setStatementDate(e.target.value)}
                  />
                  <p className="mt-1 text-xs text-muted">Date printed on your bank statement</p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted uppercase mb-1">
                    Statement Ending Balance <span className="text-crimson">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-sm text-muted">₹</span>
                    <Input
                      type="number"
                      step="0.01"
                      className="pl-7 text-base font-semibold"
                      placeholder="0.00"
                      value={endingBalanceInput}
                      onChange={(e) => setEndingBalanceInput(e.target.value)}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted">Final closing balance shown on your statement</p>
                </div>
              </div>

              <div className="mt-8 flex justify-end gap-3 border-t border-border pt-4">
                <Button
                  variant="outline"
                  onClick={() => setActiveView("HISTORY")}
                >
                  View Past Reconciliations
                </Button>
                <Button
                  className="bg-sapphire text-white hover:bg-sapphire-dark px-6"
                  disabled={startSessionMutation.isPending || !endingBalanceInput}
                  onClick={() => startSessionMutation.mutate()}
                >
                  {startSessionMutation.isPending ? "Loading Books..." : "Start Reconciling"}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : (
            /* STEP 2: ACTIVE RECONCILIATION WORKSPACE */
            <div className="space-y-4">
              {/* STICKY TOP SUMMARY BAR */}
              <div className="sticky top-0 z-20 rounded-card border border-border bg-card p-4 shadow-elevated">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="border-r border-border pr-4">
                      <div className="text-xs font-semibold uppercase text-muted">Statement Ending</div>
                      <div className="text-lg font-bold text-charcoal">
                        {formatCurrency(session.endingBalance)}
                      </div>
                      <div className="text-xs text-muted">{formatDate(session.statementDate)}</div>
                    </div>

                    <div className="border-r border-border pr-4">
                      <div className="text-xs font-semibold uppercase text-muted">Cleared Balance</div>
                      <div className="text-lg font-bold text-charcoal">
                        {formatCurrency(liveClearedBalance)}
                      </div>
                      <div className="text-xs text-muted">
                        Beg: {formatCurrency(liveBeginningBalance)}
                      </div>
                    </div>

                    <div className="border-r border-border pr-4">
                      <div className="text-xs font-semibold uppercase text-muted">Cleared Money In</div>
                      <div className="text-base font-bold text-emerald-600">
                        +{formatCurrency(clearedDepositsSum)}
                      </div>
                      <div className="text-xs text-muted">
                        {clearedDeposits.length} deposits cleared
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-semibold uppercase text-muted">Cleared Money Out</div>
                      <div className="text-base font-bold text-crimson">
                        -{formatCurrency(clearedPaymentsSum)}
                      </div>
                      <div className="text-xs text-muted">
                        {clearedPayments.length} payments cleared
                      </div>
                    </div>
                  </div>

                  {/* DIFFERENCE BADGE & ACTIONS */}
                  <div className="flex items-center gap-4">
                    <div
                      className={`flex flex-col items-end rounded-card border px-4 py-2 ${
                        isDifferenceZero
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-amber-300 bg-amber-50 text-amber-900"
                      }`}
                    >
                      <span className="text-xs font-bold uppercase tracking-wider">Difference</span>
                      <div className="flex items-center gap-1.5 text-xl font-black">
                        {isDifferenceZero && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                        {formatCurrency(liveDifference)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={saveForLaterMutation.isPending}
                        onClick={() => saveForLaterMutation.mutate()}
                      >
                        {saveForLaterMutation.isPending ? "Saving..." : "Save for later"}
                      </Button>

                      <Button
                        className={`font-semibold ${
                          isDifferenceZero
                            ? "bg-emerald-600 text-white hover:bg-emerald-700"
                            : "bg-amber-600 text-white hover:bg-amber-700"
                        }`}
                        size="sm"
                        disabled={finishMutation.isPending}
                        onClick={() => {
                          if (isDifferenceZero) {
                            finishMutation.mutate(false);
                          } else {
                            setShowDiscrepancyModal(true);
                          }
                        }}
                      >
                        {finishMutation.isPending ? "Finalizing..." : "Finish now"}
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-muted hover:text-charcoal"
                        onClick={() => {
                          if (confirm("Close reconciliation session? Unsaved checkbox states will be lost.")) {
                            setSession(null);
                          }
                        }}
                      >
                        Close
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              {/* SEARCH & TAB TOOLBAR */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-card border border-border bg-card p-3 shadow-card">
                <div className="flex items-center gap-2">
                  <button
                    className={`rounded-btn px-4 py-1.5 text-sm font-semibold transition-colors ${
                      itemTab === "ALL"
                        ? "bg-sapphire text-white"
                        : "border border-border bg-white text-charcoal hover:bg-gold-tint"
                    }`}
                    onClick={() => setItemTab("ALL")}
                  >
                    All ({allDeposits.length + allPayments.length})
                  </button>
                  <button
                    className={`rounded-btn px-4 py-1.5 text-sm font-semibold transition-colors ${
                      itemTab === "PAYMENTS"
                        ? "bg-sapphire text-white"
                        : "border border-border bg-white text-charcoal hover:bg-gold-tint"
                    }`}
                    onClick={() => setItemTab("PAYMENTS")}
                  >
                    Payments / Money Out ({allPayments.length})
                  </button>
                  <button
                    className={`rounded-btn px-4 py-1.5 text-sm font-semibold transition-colors ${
                      itemTab === "DEPOSITS"
                        ? "bg-sapphire text-white"
                        : "border border-border bg-white text-charcoal hover:bg-gold-tint"
                    }`}
                    onClick={() => setItemTab("DEPOSITS")}
                  >
                    Deposits / Money In ({allDeposits.length})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative w-64">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
                    <Input
                      placeholder="Search payee, ref, desc..."
                      className="h-9 pl-8 text-sm"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleBulkToggle(displayItems, !allVisibleCleared)}
                  >
                    {allVisibleCleared ? "Uncheck All Visible" : "Check All Visible"}
                  </Button>
                </div>
              </div>

              {/* CHECKLIST DATA TABLE */}
              <div className="overflow-hidden rounded-card border border-border bg-card shadow-card">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border bg-slate-50 text-xs font-semibold uppercase text-muted">
                      <tr>
                        <th className="w-12 px-4 py-3 text-center">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-border text-sapphire"
                            checked={allVisibleCleared}
                            onChange={(e) => handleBulkToggle(displayItems, e.target.checked)}
                          />
                        </th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Ref / Entry #</th>
                        <th className="px-4 py-3">Payee / Description</th>
                        <th className="px-4 py-3 text-right">Cleared Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {displayItems.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-muted">
                            No book transactions found matching this filter up to statement date.
                          </td>
                        </tr>
                      ) : (
                        displayItems.map((item) => {
                          const key = `${item.sourceType}:${item.id}`;
                          const isCleared = clearedItemKeys.has(key);
                          const isDeposit = item.direction === "DEPOSIT";

                          return (
                            <tr
                              key={key}
                              className={`cursor-pointer transition-colors ${
                                isCleared ? "bg-sapphire/5 hover:bg-sapphire/10" : "hover:bg-slate-50"
                              }`}
                              onClick={() => handleToggleItem(item.sourceType, item.id)}
                            >
                              <td className="px-4 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 rounded border-border text-sapphire cursor-pointer"
                                  checked={isCleared}
                                  onChange={() => handleToggleItem(item.sourceType, item.id)}
                                />
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 font-medium text-charcoal">
                                {formatDate(item.date)}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                                    isDeposit
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-slate-100 text-charcoal"
                                  }`}
                                >
                                  {isDeposit ? "Deposit" : "Payment"}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted">
                                {item.reference || "—"}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-charcoal">
                                  {item.payeeOrParty || "—"}
                                </div>
                                <div className="line-clamp-1 text-xs text-muted">{item.narration}</div>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-right font-semibold">
                                <span className={isDeposit ? "text-emerald-700" : "text-crimson"}>
                                  {isDeposit ? "+" : "-"}
                                  {formatCurrency(item.amount)}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= HISTORY & REPORTS VIEW ================= */}
      {activeView === "HISTORY" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-charcoal">Past Reconciliations</h2>
            <Button
              className="bg-sapphire text-white hover:bg-sapphire-dark"
              size="sm"
              onClick={() => setActiveView("WORKSPACE")}
            >
              Start New Reconciliation
            </Button>
          </div>

          <div className="overflow-hidden rounded-card border border-border bg-card shadow-card">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-slate-50 text-xs font-semibold uppercase text-muted">
                  <tr>
                    <th className="px-4 py-3">Statement Date</th>
                    <th className="px-4 py-3">Reconciled On</th>
                    <th className="px-4 py-3 text-right">Ending Balance</th>
                    <th className="px-4 py-3 text-right">Difference</th>
                    <th className="px-4 py-3 text-right">Adjustment</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-muted">
                        No previous reconciliations found for this account.
                      </td>
                    </tr>
                  ) : (
                    history.map((row, idx) => {
                      const isLatest = idx === 0 && row.status === "RECONCILED";

                      return (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="whitespace-nowrap px-4 py-3 font-semibold text-charcoal">
                            {formatDate(row.statementDate)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">
                            {row.reconciledAt ? formatDate(row.reconciledAt) : "—"}
                            {(row.reconciledByName || row.reconciledBy) &&
                              ` by ${row.reconciledByName || row.reconciledBy}`}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-charcoal">
                            {formatCurrency(row.endingBalance)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs">
                            {Math.abs(row.difference) < 0.01 ? (
                              <span className="text-emerald-600 font-semibold">₹0.00</span>
                            ) : (
                              <span className="text-amber-600 font-semibold">{formatCurrency(row.difference)}</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right text-xs">
                            {row.autoAdjustmentAmount && Math.abs(row.autoAdjustmentAmount) > 0.01 ? (
                              <span className="font-semibold text-purple-700">
                                {formatCurrency(row.autoAdjustmentAmount)}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-center">
                            <div className="inline-flex flex-col items-center gap-1">
                              <span
                                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                                  row.status === "RECONCILED"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : row.status === "UNDONE"
                                    ? "bg-slate-100 text-muted line-through"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {row.status}
                              </span>
                              {row.discrepancyCount && row.discrepancyCount > 0 ? (
                                <span
                                  title="Transactions in this reconciled period were modified or deleted after reconciliation"
                                  className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700"
                                >
                                  <ShieldAlert className="h-3 w-3" />
                                  {row.discrepancyCount} change{row.discrepancyCount > 1 ? "s" : ""}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setReportSectionTab("ALL");
                                  setReportSearchQuery("");
                                  setSelectedReportRow(row);
                                }}
                              >
                                <FileText className="mr-1 h-3.5 w-3.5" />
                                Report
                              </Button>

                              {isLatest && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="text-crimson hover:bg-crimson/10"
                                  disabled={undoMutation.isPending}
                                  onClick={() => {
                                    if (
                                      confirm(
                                        `Are you sure you want to undo the reconciliation for statement dated ${formatDate(
                                          row.statementDate
                                        )}? All cleared lines will be unlocked.`
                                      )
                                    ) {
                                      undoMutation.mutate(row.id);
                                    }
                                  }}
                                >
                                  <Undo2 className="mr-1 h-3.5 w-3.5" />
                                  Undo
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= DISCREPANCY ADJUSTMENT CONFIRMATION MODAL ================= */}
      {showDiscrepancyModal && session && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-card border border-border bg-card p-6 shadow-elevated">
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-amber-100 p-2 text-amber-600">
                <AlertCircle className="h-6 w-6" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-charcoal">Unreconciled Difference</h3>
                <p className="mt-1 text-sm text-muted">
                  You have an unreconciled difference of{" "}
                  <strong className="text-amber-800">{formatCurrency(liveDifference)}</strong> between
                  your statement ending balance and the cleared balance.
                </p>
              </div>
            </div>

            <div className="mt-6 rounded-card border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-2">
              <p className="font-semibold">What would you like to do?</p>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  <strong>Keep working:</strong> Review uncleared deposits or payments and adjust your
                  checkmarks to reach ₹0.00 difference.
                </li>
                <li>
                  <strong>Auto-adjust:</strong> Create an automatic adjustment entry in your ledger to the
                  &quot;Reconciliation Discrepancies&quot; account and finalize this statement.
                </li>
              </ul>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setShowDiscrepancyModal(false)}
              >
                Keep Working
              </Button>
              <Button
                className="bg-amber-600 text-white hover:bg-amber-700"
                disabled={finishMutation.isPending}
                onClick={() => finishMutation.mutate(true)}
              >
                {finishMutation.isPending ? "Creating adjustment..." : "Create Adjustment & Finish"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ================= RECONCILIATION STATEMENT REPORT MODAL ================= */}
      {selectedReportRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-card border border-border bg-card shadow-elevated">
            {/* Modal Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-charcoal">Reconciliation Report</h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      selectedReportRow.status === "RECONCILED"
                        ? "bg-emerald-100 text-emerald-800"
                        : selectedReportRow.status === "UNDONE"
                        ? "bg-slate-100 text-muted line-through"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {selectedReportRow.status}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {reportData?.reconciliation.bankAccount.bankName || selectedAccount?.bankName}
                  {(reportData?.reconciliation.bankAccount.accountName || selectedAccount?.accountName) &&
                    ` — ${reportData?.reconciliation.bankAccount.accountName || selectedAccount?.accountName}`}
                  {reportData?.reconciliation.bankAccount.glAccountCode &&
                    ` (${reportData.reconciliation.bankAccount.glAccountCode} • ${reportData.reconciliation.bankAccount.glAccountName})`}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Statement Ending Date: <strong>{formatDate(selectedReportRow.statementDate)}</strong>
                  {reportData?.reconciliation.reconciledPeriodStart && (
                    <>
                      {" "}
                      • Period after {formatDate(reportData.reconciliation.reconciledPeriodStart)}
                    </>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refetchReport()}
                  disabled={reportLoading}
                >
                  <RefreshCw className={`mr-1 h-3.5 w-3.5 ${reportLoading ? "animate-spin" : ""}`} />
                  Refresh Audit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!reportData}
                  onClick={() => reportData && handlePrintReport(reportData)}
                >
                  <Printer className="mr-1 h-3.5 w-3.5" />
                  Print Report
                </Button>
                <Button variant="outline" size="sm" onClick={() => setSelectedReportRow(null)}>
                  Close
                </Button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {reportLoading && !reportData ? (
                <div className="py-16 text-center text-sm text-muted">
                  Loading statement transactions and running QuickBooks discrepancy audit...
                </div>
              ) : reportError ? (
                <div className="rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  Failed to load full reconciliation report details.{" "}
                  <button className="underline font-semibold" onClick={() => refetchReport()}>
                    Retry
                  </button>
                </div>
              ) : reportData ? (
                <>
                  {/* Post-Reconciliation Discrepancy Banner / Audit Table */}
                  {reportData.discrepancies.length > 0 ? (
                    <div className="rounded-card border border-red-300 bg-red-50/70 p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                          <div>
                            <h4 className="text-sm font-bold text-red-900">
                              Reconciliation Discrepancy Alert — {reportData.discrepancies.length} Post-Reconciliation{" "}
                              {reportData.discrepancies.length === 1 ? "Change" : "Changes"} Detected
                            </h4>
                            <p className="mt-0.5 text-xs text-red-800">
                              Transactions in this reconciled period were modified, voided, unreconciled, backdated, or
                              deleted after reconciliation finished on{" "}
                              <strong>
                                {formatDate(
                                  reportData.reconciliation.reconciledAt || reportData.reconciliation.statementDate
                                )}
                              </strong>
                              . In QuickBooks Online logic, changes to cleared transactions alter your Beginning Balance
                              for subsequent statements.
                            </p>
                          </div>
                        </div>

                        <div className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-right">
                          <div className="text-[10px] font-semibold uppercase text-red-700">
                            Net Effect on Reconciled Balance
                          </div>
                          <div
                            className={`text-sm font-bold font-mono ${
                              reportData.summary.totalDiscrepancyImpact < 0
                                ? "text-red-700"
                                : reportData.summary.totalDiscrepancyImpact > 0
                                ? "text-emerald-700"
                                : "text-charcoal"
                            }`}
                          >
                            {reportData.summary.totalDiscrepancyImpact > 0 ? "+" : ""}
                            {formatCurrency(reportData.summary.totalDiscrepancyImpact)}
                          </div>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded border border-red-200 bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-red-100 bg-red-50/60 text-[11px] font-semibold uppercase text-red-900">
                            <tr>
                              <th className="px-3 py-2">Txn Date</th>
                              <th className="px-3 py-2">Change Type</th>
                              <th className="px-3 py-2">Ref / Narration &amp; Reason</th>
                              <th className="px-3 py-2 text-right">Reconciled Amt</th>
                              <th className="px-3 py-2 text-right">Current Amt</th>
                              <th className="px-3 py-2 text-right">Balance Effect</th>
                              <th className="px-3 py-2">Changed By / When</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-red-100">
                            {reportData.discrepancies.map((d) => {
                              const badge = getChangeLabel(d.changeType);
                              return (
                                <tr key={d.id} className="hover:bg-red-50/30">
                                  <td className="whitespace-nowrap px-3 py-2 text-charcoal">
                                    <div>{d.originalDate ? formatDate(d.originalDate) : "—"}</div>
                                    {d.currentDate && d.currentDate !== d.originalDate && (
                                      <div className="text-[10px] text-red-700">
                                        Now: {formatDate(d.currentDate)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2">
                                    <span
                                      className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                                    >
                                      {badge.label}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2">
                                    <div className="font-medium text-charcoal">
                                      {d.reference ? `${d.reference} — ` : ""}
                                      {d.narration}
                                    </div>
                                    <div className="text-[11px] text-muted">{d.details}</div>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-charcoal">
                                    {formatCurrency(d.originalAmount)}
                                    {d.originalDirection && (
                                      <span className="ml-1 text-[10px] text-muted">
                                        ({d.originalDirection === "DEPOSIT" ? "Cr/Dep" : "Dr/Pmt"})
                                      </span>
                                    )}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-charcoal">
                                    {formatCurrency(d.currentAmount)}
                                  </td>
                                  <td
                                    className={`whitespace-nowrap px-3 py-2 text-right font-mono font-bold ${
                                      d.effectOnReconciledBalance < 0
                                        ? "text-red-700"
                                        : d.effectOnReconciledBalance > 0
                                        ? "text-emerald-700"
                                        : "text-muted"
                                    }`}
                                  >
                                    {d.effectOnReconciledBalance > 0 ? "+" : ""}
                                    {formatCurrency(d.effectOnReconciledBalance)}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-[11px] text-muted">
                                    <div className="font-medium text-charcoal">{d.changedBy || "System / Ledger"}</div>
                                    {d.changedAt && <div>{formatDate(d.changedAt)}</div>}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-card border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                      <span>
                        <strong>Reconciliation Integrity Verified:</strong> No transactions in this reconciled period
                        have been modified or deleted since reconciliation was completed.
                      </span>
                    </div>
                  )}

                  {/* Statement Summary & Book Register Summary Grid */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="rounded-card border border-border bg-slate-50 p-4">
                      <div className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted">
                        Statement Summary
                      </div>
                      <div className="space-y-1.5 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted">Beginning Balance:</span>
                          <span className="font-mono font-medium">
                            {formatCurrency(reportData.summary.beginningBalance)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">
                            Cleared Deposits &amp; Other Credits ({reportData.summary.clearedDepositsCount}):
                          </span>
                          <span className="font-mono font-medium text-emerald-700">
                            +{formatCurrency(reportData.summary.clearedDepositsAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">
                            Cleared Checks &amp; Payments ({reportData.summary.clearedPaymentsCount}):
                          </span>
                          <span className="font-mono font-medium text-crimson">
                            -{formatCurrency(reportData.summary.clearedPaymentsAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-border pt-2 font-semibold text-charcoal">
                          <span>Cleared Balance:</span>
                          <span className="font-mono">{formatCurrency(reportData.summary.clearedBalance)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-base text-charcoal">
                          <span>Statement Ending Balance:</span>
                          <span className="font-mono">
                            {formatCurrency(reportData.summary.statementEndingBalance)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-card border border-border bg-slate-50 p-4">
                      <div className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted">
                        Register / Book Summary (as of {formatDate(reportData.reconciliation.statementDate)})
                      </div>
                      <div className="space-y-1.5 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted">Cleared Balance (as of Reconciliation):</span>
                          <span className="font-mono font-medium">
                            {formatCurrency(reportData.summary.clearedBalance)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">
                            Uncleared Deposits in Transit ({reportData.summary.unclearedDepositsCount}):
                          </span>
                          <span className="font-mono font-medium text-emerald-700">
                            +{formatCurrency(reportData.summary.unclearedDepositsAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">
                            Uncleared Checks &amp; Payments ({reportData.summary.unclearedPaymentsCount}):
                          </span>
                          <span className="font-mono font-medium text-crimson">
                            -{formatCurrency(reportData.summary.unclearedPaymentsAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-border pt-2 font-bold text-charcoal">
                          <span>Register Balance as of Statement Date:</span>
                          <span className="font-mono">
                            {formatCurrency(reportData.summary.registerEndingBalanceAsOfStatementDate)}
                          </span>
                        </div>
                        {Math.abs(reportData.summary.totalDiscrepancyImpact) > 0.01 && (
                          <div className="flex justify-between text-xs font-semibold text-red-700">
                            <span>Current Reconciled Balance After Changes:</span>
                            <span className="font-mono">
                              {formatCurrency(reportData.summary.currentReconciledBalanceAfterChanges)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {Math.abs(reportData.summary.autoAdjustmentAmount) > 0.01 && (
                    <div className="rounded-card border border-purple-200 bg-purple-50 p-3 text-xs text-purple-900">
                      <strong>Auto-Adjustment Posted:</strong>{" "}
                      {formatCurrency(reportData.summary.autoAdjustmentAmount)} was posted to the Reconciliation
                      Discrepancies ledger account to balance this statement
                      {reportData.reconciliation.autoAdjustmentEntryNo
                        ? ` (Entry #${reportData.reconciliation.autoAdjustmentEntryNo})`
                        : ""}
                      .
                    </div>
                  )}

                  {/* Transaction Section Filter Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: "ALL", label: "All Sections" },
                          {
                            id: "CLEARED_DEPOSITS",
                            label: `Cleared Deposits (${reportData.clearedDeposits.length})`,
                          },
                          {
                            id: "CLEARED_PAYMENTS",
                            label: `Cleared Payments (${reportData.clearedPayments.length})`,
                          },
                          {
                            id: "UNCLEARED",
                            label: `Uncleared (${
                              reportData.unclearedDeposits.length + reportData.unclearedPayments.length
                            })`,
                          },
                          ...(reportData.discrepancies.length > 0
                            ? [
                                {
                                  id: "DISCREPANCIES" as const,
                                  label: `Discrepancies (${reportData.discrepancies.length})`,
                                },
                              ]
                            : []),
                        ] as Array<{
                          id: "ALL" | "DISCREPANCIES" | "CLEARED_DEPOSITS" | "CLEARED_PAYMENTS" | "UNCLEARED";
                          label: string;
                        }>
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setReportSectionTab(tab.id)}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                            reportSectionTab === tab.id
                              ? "bg-charcoal text-white"
                              : "bg-slate-100 text-muted hover:bg-slate-200 hover:text-charcoal"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" />
                      <Input
                        value={reportSearchQuery}
                        onChange={(e) => setReportSearchQuery(e.target.value)}
                        placeholder="Filter transactions..."
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                  </div>

                  {/* Transaction Tables */}
                  {(() => {
                    const q = reportSearchQuery.trim().toLowerCase();
                    const filterRows = (rows: ReconciliationReportTransaction[]) =>
                      !q
                        ? rows
                        : rows.filter(
                            (r) =>
                              r.date.toLowerCase().includes(q) ||
                              (r.reference || "").toLowerCase().includes(q) ||
                              (r.payeeOrParty || "").toLowerCase().includes(q) ||
                              r.narration.toLowerCase().includes(q) ||
                              String(r.amount).includes(q)
                          );

                    const renderTxnSection = (
                      title: string,
                      rows: ReconciliationReportTransaction[],
                      totalAmount: number,
                      tone: "deposit" | "payment" | "uncleared",
                      emptyText: string
                    ) => {
                      const filtered = filterRows(rows);
                      return (
                        <div className="overflow-hidden rounded-card border border-border">
                          <div className="flex items-center justify-between border-b border-border bg-slate-50 px-4 py-2.5">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-charcoal">
                              {title} ({filtered.length})
                            </h4>
                            <span
                              className={`font-mono text-xs font-bold ${
                                tone === "deposit"
                                  ? "text-emerald-700"
                                  : tone === "payment"
                                  ? "text-crimson"
                                  : "text-charcoal"
                              }`}
                            >
                              {tone === "deposit" ? "+" : tone === "payment" ? "-" : ""}
                              {formatCurrency(totalAmount)}
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-border bg-white text-[11px] font-semibold uppercase text-muted">
                                <tr>
                                  <th className="px-3 py-2">Date</th>
                                  <th className="px-3 py-2">Ref / Source</th>
                                  <th className="px-3 py-2">Payee / Narration</th>
                                  <th className="px-3 py-2 text-center">Audit Status</th>
                                  <th className="px-3 py-2 text-right">Amount</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border bg-white">
                                {filtered.length === 0 ? (
                                  <tr>
                                    <td colSpan={5} className="py-6 text-center text-muted">
                                      {emptyText}
                                    </td>
                                  </tr>
                                ) : (
                                  filtered.map((tx) => (
                                    <tr
                                      key={`${tx.sourceType}-${tx.id}-${tx.transactionId}`}
                                      className={
                                        tx.status !== "CLEARED" && tx.status !== "UNCLEARED"
                                          ? "bg-red-50/40"
                                          : "hover:bg-slate-50"
                                      }
                                    >
                                      <td className="whitespace-nowrap px-3 py-2 text-charcoal">
                                        {formatDate(tx.date)}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-charcoal">
                                        {tx.reference || `${tx.sourceType} #${tx.transactionId}`}
                                      </td>
                                      <td className="px-3 py-2 text-charcoal">
                                        {tx.payeeOrParty && (
                                          <span className="mr-1.5 font-semibold">{tx.payeeOrParty}:</span>
                                        )}
                                        <span>{tx.narration}</span>
                                        {tx.status !== "CLEARED" &&
                                          tx.status !== "UNCLEARED" &&
                                          tx.currentAmount != null &&
                                          Math.abs(tx.currentAmount - tx.amount) > 0.01 && (
                                            <div className="text-[10px] font-semibold text-red-700">
                                              Current ledger amount: {formatCurrency(tx.currentAmount)}
                                            </div>
                                          )}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-2 text-center">
                                        {tx.status === "CLEARED" ? (
                                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                            Cleared
                                          </span>
                                        ) : tx.status === "UNCLEARED" ? (
                                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                            {tx.direction === "DEPOSIT" ? "In Transit" : "Outstanding"}
                                          </span>
                                        ) : (
                                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800">
                                            {tx.status.replace("_", " ")}
                                          </span>
                                        )}
                                      </td>
                                      <td
                                        className={`whitespace-nowrap px-3 py-2 text-right font-mono font-semibold ${
                                          tx.direction === "DEPOSIT" ? "text-emerald-700" : "text-charcoal"
                                        }`}
                                      >
                                        {tx.direction === "PAYMENT" && tone === "uncleared" ? "-" : ""}
                                        {formatCurrency(tx.amount)}
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    };

                    const unclearedCombined = [...reportData.unclearedDeposits, ...reportData.unclearedPayments].sort(
                      (a, b) => a.date.localeCompare(b.date)
                    );
                    const unclearedNet =
                      reportData.summary.unclearedDepositsAmount - reportData.summary.unclearedPaymentsAmount;

                    return (
                      <div className="space-y-4">
                        {(reportSectionTab === "ALL" || reportSectionTab === "CLEARED_DEPOSITS") &&
                          renderTxnSection(
                            "Cleared Deposits and Other Credits",
                            reportData.clearedDeposits,
                            reportData.summary.clearedDepositsAmount,
                            "deposit",
                            "No cleared deposits match your filter."
                          )}

                        {(reportSectionTab === "ALL" || reportSectionTab === "CLEARED_PAYMENTS") &&
                          renderTxnSection(
                            "Cleared Checks and Payments",
                            reportData.clearedPayments,
                            reportData.summary.clearedPaymentsAmount,
                            "payment",
                            "No cleared payments match your filter."
                          )}

                        {(reportSectionTab === "ALL" || reportSectionTab === "UNCLEARED") &&
                          renderTxnSection(
                            `Uncleared Transactions as of ${formatDate(reportData.reconciliation.statementDate)}`,
                            unclearedCombined,
                            unclearedNet,
                            "uncleared",
                            "No uncleared transactions as of this statement date."
                          )}
                      </div>
                    );
                  })()}

                  <div className="border-t border-border pt-3 text-xs text-muted">
                    Reconciliation completed on{" "}
                    <strong>
                      {formatDate(
                        reportData.reconciliation.reconciledAt || reportData.reconciliation.statementDate
                      )}
                    </strong>
                    {(reportData.reconciliation.reconciledByName || reportData.reconciliation.reconciledBy) && (
                      <>
                        {" "}
                        by{" "}
                        <strong>
                          {reportData.reconciliation.reconciledByName || reportData.reconciliation.reconciledBy}
                        </strong>
                        {reportData.reconciliation.reconciledByEmail &&
                          reportData.reconciliation.reconciledByName !==
                            reportData.reconciliation.reconciledByEmail &&
                          ` (${reportData.reconciliation.reconciledByEmail})`}
                      </>
                    )}
                    .
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
