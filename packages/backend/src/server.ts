import "express-async-errors";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { env } from "./lib/env";
import { logger } from "./lib/logger";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { authRoutes } from "./routes/authRoutes";
import { advanceRoutes } from "./routes/advanceRoutes";
import { bankingRoutes } from "./routes/bankingRoutes";
import { billRoutes } from "./routes/billRoutes";
import { customerRoutes } from "./routes/customerRoutes";
import { dashboardRoutes } from "./routes/dashboardRoutes";
import { invoiceRoutes } from "./routes/invoiceRoutes";
import { journalRoutes } from "./routes/journalRoutes";
import { expenseRoutes } from "./routes/expenseRoutes";
import { jobWorkRoutes } from "./routes/jobWorkRoutes";
import { karigarRoutes } from "./routes/karigarRoutes";
import { ledgerRoutes } from "./routes/ledgerRoutes";
import { itemRoutes } from "./routes/itemRoutes";
import { inventoryRoutes } from "./routes/inventoryRoutes";
import { metalRateRoutes } from "./routes/metalRateRoutes";
import { accountRoutes } from "./routes/accountRoutes";
import { employeeRoutes } from "./routes/employeeRoutes";
import { noteRoutes } from "./routes/noteRoutes";
import { payrollRoutes } from "./routes/payrollRoutes";
import { schemeRoutes } from "./routes/schemeRoutes";
import { searchRoutes } from "./routes/searchRoutes";
import { reportRoutes } from "./routes/reportRoutes";
import { supplierRoutes } from "./routes/supplierRoutes";
import { systemRoutes } from "./routes/systemRoutes";
import { taxRoutes } from "./routes/taxRoutes";
import { settingsRoutes } from "./routes/settingsRoutes";
import { financialYearRoutes } from "./routes/financialYearRoutes";
import { companyRoutes, invitationRoutes } from "./routes/companyRoutes";
import { productServiceRoutes } from "./routes/productServiceRoutes";
import { settlementRoutes } from "./routes/settlementRoutes";
import { paymentRoutes } from "./routes/paymentRoutes";
import { auditRoutes } from "./routes/auditRoutes";
import { transactionRoutes } from "./routes/transactionRoutes";
import fixedAssetRoutes from "./routes/fixedAssetRoutes";
import { labelRoutes } from "./routes/labelRoutes";
import { authMiddleware } from "./middleware/authMiddleware";
import { requireCompanyContext } from "./middleware/companyContext";
import { writeAuditMiddleware } from "./middleware/writeAuditMiddleware";
import { prisma } from "./lib/prisma";

const app = express();

// Support Chrome Private Network Access (PNA) for public web apps (e.g. Vercel) connecting to local backend
app.use((req, res, next) => {
  if (req.headers["access-control-request-private-network"]) {
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
  next();
});

app.use(
  cors({
    origin: (origin, callback) => {
      const configuredOrigins = (process.env.CORS_ORIGIN ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const defaultAllowed = ["http://localhost:5173", "http://localhost:5174", "http://localhost:5175"];
      const allowedOrigins = [...defaultAllowed, ...configuredOrigins];

      if (
        !origin ||
        allowedOrigins.includes(origin) ||
        origin.endsWith(".vercel.app")
      ) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
    exposedHeaders: ["Content-Disposition"],
  }),
);

app.use(express.json({ limit: "4mb" }));
app.use(cookieParser());

app.get(["/health", "/api/health", "/api/v1/health"], async (req, res) => {
  if (req.query.db !== "1") {
    return res.status(200).json({ success: true, data: { status: "ok" } });
  }
  let dbHost = "unset";
  try {
    if (process.env.DATABASE_URL) {
      const parsed = new URL(process.env.DATABASE_URL);
      dbHost = `${parsed.hostname}:${parsed.port || "5432"}`;
    }
  } catch {
    dbHost = "invalid-url";
  }
  try {
    await Promise.race([
      prisma.$queryRawUnsafe("SELECT 1"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("DB_PROBE_TIMEOUT_5S")), 5000)),
    ]);
    return res.status(200).json({ success: true, data: { status: "ok", db: "connected", dbHost } });
  } catch (err: any) {
    return res.status(503).json({
      success: false,
      error: {
        code: err?.code || "DB_UNAVAILABLE",
        message: err?.message?.split("\n").slice(-2).join(" ") || "Database connection failed",
        dbHost,
      },
    });
  }
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1", companyRoutes);
app.use("/api/v1", invitationRoutes);

app.use("/api/v1/dashboard", authMiddleware, requireCompanyContext, writeAuditMiddleware, dashboardRoutes);
app.use("/api/v1/invoices", authMiddleware, requireCompanyContext, writeAuditMiddleware, invoiceRoutes);
app.use("/api/v1/journal", authMiddleware, requireCompanyContext, writeAuditMiddleware, journalRoutes);
app.use("/api/v1/expenses", authMiddleware, requireCompanyContext, writeAuditMiddleware, expenseRoutes);
app.use("/api/v1/ledger", authMiddleware, requireCompanyContext, writeAuditMiddleware, ledgerRoutes);
app.use("/api/v1/customers", authMiddleware, requireCompanyContext, writeAuditMiddleware, customerRoutes);
app.use("/api/v1/advances", authMiddleware, requireCompanyContext, writeAuditMiddleware, advanceRoutes);
app.use("/api/v1/suppliers", authMiddleware, requireCompanyContext, writeAuditMiddleware, supplierRoutes);
app.use("/api/v1/bills", authMiddleware, requireCompanyContext, writeAuditMiddleware, billRoutes);
app.use("/api/v1/bank-accounts", authMiddleware, requireCompanyContext, writeAuditMiddleware, bankingRoutes);
app.use("/api/v1/reports", authMiddleware, requireCompanyContext, writeAuditMiddleware, reportRoutes);
app.use("/api/v1/tax", authMiddleware, requireCompanyContext, writeAuditMiddleware, taxRoutes);
app.use("/api/v1/settings", authMiddleware, requireCompanyContext, writeAuditMiddleware, settingsRoutes);
app.use("/api/v1/items", authMiddleware, requireCompanyContext, writeAuditMiddleware, itemRoutes);
app.use("/api/v1/inventory", authMiddleware, requireCompanyContext, writeAuditMiddleware, inventoryRoutes);
app.use("/api/v1/metal-rates", authMiddleware, requireCompanyContext, writeAuditMiddleware, metalRateRoutes);
app.use("/api/v1/karigar", authMiddleware, requireCompanyContext, writeAuditMiddleware, karigarRoutes);
app.use("/api/v1/job-work", authMiddleware, requireCompanyContext, writeAuditMiddleware, jobWorkRoutes);
app.use("/api/v1/accounts", authMiddleware, requireCompanyContext, writeAuditMiddleware, accountRoutes);
app.use("/api/v1/financial-years", authMiddleware, requireCompanyContext, writeAuditMiddleware, financialYearRoutes);
app.use("/api/v1/search", authMiddleware, requireCompanyContext, writeAuditMiddleware, searchRoutes);
app.use("/api/v1/schemes", authMiddleware, requireCompanyContext, writeAuditMiddleware, schemeRoutes);
app.use("/api/v1/employees", authMiddleware, requireCompanyContext, writeAuditMiddleware, employeeRoutes);
app.use("/api/v1/payroll", authMiddleware, requireCompanyContext, writeAuditMiddleware, payrollRoutes);
app.use("/api/v1", authMiddleware, requireCompanyContext, writeAuditMiddleware, noteRoutes);
app.use("/api/v1", authMiddleware, requireCompanyContext, writeAuditMiddleware, systemRoutes);
app.use("/api/v1/product-services", authMiddleware, requireCompanyContext, writeAuditMiddleware, productServiceRoutes);
app.use("/api/v1/payments", authMiddleware, requireCompanyContext, writeAuditMiddleware, paymentRoutes);
app.use("/api/v1/audit", auditRoutes);
app.use("/api/v1/transactions", transactionRoutes);
app.use("/api/v1/fixed-assets", authMiddleware, requireCompanyContext, writeAuditMiddleware, fixedAssetRoutes);
app.use("/api/v1/labels", authMiddleware, requireCompanyContext, writeAuditMiddleware, labelRoutes);
app.use("/api/v1", settlementRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

// Prevent server crash on unhandled promise rejections (e.g. DB connection issues)
process.on("unhandledRejection", (reason, promise) => {
  logger.error(`Unhandled Promise Rejection: ${reason}`);
  console.error(reason, promise);
});

process.on("uncaughtException", (error) => {
  logger.error(`Uncaught Exception: ${error.message}`);
  console.error(error);
});

export default app;

if (!process.env.VERCEL) {
  app.listen(env.PORT, () => {
    logger.info(`HKS Accounting API running on http://localhost:${env.PORT}`);
  });
}
