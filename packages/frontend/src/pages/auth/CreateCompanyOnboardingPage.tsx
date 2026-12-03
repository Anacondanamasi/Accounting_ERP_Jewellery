import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, ArrowLeft, CheckCircle2 } from "lucide-react";
import { companyService } from "@/services/companyService";
import { useAuthStore } from "@/stores/authStore";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

const FISCAL_YEAR_OPTIONS = [
  { value: "04-01", label: "April 1 – March 31 (India FY)" },
  { value: "01-01", label: "January 1 – December 31 (Calendar Year)" },
  { value: "07-01", label: "July 1 – June 30" },
  { value: "10-01", label: "October 1 – September 30" },
];

const COUNTRY_OPTIONS = [
  { code: "IN", name: "India (IN)", currency: "INR", timezone: "Asia/Kolkata", fy: "04-01" },
  { code: "AE", name: "United Arab Emirates (AE)", currency: "AED", timezone: "Asia/Dubai", fy: "01-01" },
  { code: "US", name: "United States (US)", currency: "USD", timezone: "America/New_York", fy: "01-01" },
  { code: "GB", name: "United Kingdom (GB)", currency: "GBP", timezone: "Europe/London", fy: "04-01" },
  { code: "SG", name: "Singapore (SG)", currency: "SGD", timezone: "Asia/Singapore", fy: "01-01" },
];

export const CreateCompanyOnboardingPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const companies = useAuthStore((state) => state.companies);
  const switchCompany = useAuthStore((state) => state.switchCompany);
  const setAuth = useAuthStore((state) => state.setAuth);
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const refreshToken = useAuthStore((state) => state.refreshToken);

  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    name: "",
    legalName: "",
    taxId: "",
    industry: "Jewellery & Luxury Goods",
    countryCode: "IN",
    currencyCode: "INR",
    fiscalYearStart: "04-01",
    timezone: "Asia/Kolkata",
  });

  const isValid =
    form.name.trim().length >= 2 &&
    form.countryCode.trim().length === 2 &&
    form.currencyCode.trim().length === 3 &&
    /^\d{2}-\d{2}$/.test(form.fiscalYearStart) &&
    form.timezone.trim().length >= 2;

  const handleCountryChange = (code: string) => {
    const preset = COUNTRY_OPTIONS.find((c) => c.code === code);
    if (preset) {
      setForm((prev) => ({
        ...prev,
        countryCode: preset.code,
        currencyCode: preset.currency,
        timezone: preset.timezone,
        fiscalYearStart: preset.fy,
      }));
    } else {
      setForm((prev) => ({ ...prev, countryCode: code.toUpperCase().slice(0, 2) }));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !token) {
      toast.error("Please sign in again to create an organisation.");
      navigate("/login");
      return;
    }
    if (!isValid) {
      toast.error("Please enter a valid organisation name and regional settings.");
      return;
    }

    try {
      setLoading(true);
      const payload = {
        name: form.name.trim(),
        legalName: form.legalName.trim() || null,
        taxId: form.taxId.trim() ? form.taxId.trim().toUpperCase() : null,
        industry: form.industry.trim() || null,
        countryCode: form.countryCode.trim().toUpperCase(),
        currencyCode: form.currencyCode.trim().toUpperCase(),
        fiscalYearStart: form.fiscalYearStart,
        timezone: form.timezone.trim(),
      };

      const createdCompany = await companyService.create(payload);
      const updatedCompanies = await companyService.list();
      setAuth({
        user,
        token: createdCompany.accessToken ?? token,
        refreshToken: refreshToken ?? undefined,
        companies: updatedCompanies,
        currentCompanyId: createdCompany.id,
      });
      switchCompany(createdCompany.id);
      queryClient.clear();
      toast.success(`"${payload.name}" is ready!`);
      navigate("/");
    } catch (err: any) {
      const errorMessage =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.userMessage ||
        "Unable to create organisation. Please try again.";
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-card bg-gold/15 text-gold">
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-3xl font-bold text-charcoal">Create Organisation</h1>
              <p className="text-sm text-muted">Set up your jewellery business workspace in one step.</p>
            </div>
          </div>

          {companies.length > 0 && (
            <button
              className="inline-flex items-center gap-1.5 text-sm font-medium text-sapphire hover:underline"
              onClick={() => navigate("/select-company")}
              type="button"
            >
              <ArrowLeft className="h-4 w-4" />
              Switch company
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="rounded-card border border-border bg-card p-6 shadow-card space-y-6">
          {/* Business Identity */}
          <div className="space-y-4">
            <h2 className="border-b border-border pb-2 text-xs font-semibold uppercase tracking-wider text-muted">
              Business Identity
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Organisation / Trade Name"
                placeholder="e.g. Mehta Jewellers"
                required
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              />
              <Input
                label="Legal Name (Optional)"
                placeholder="e.g. Mehta Jewellers Pvt. Ltd."
                value={form.legalName}
                onChange={(e) => setForm((prev) => ({ ...prev, legalName: e.target.value }))}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="GSTIN / Tax ID (Optional)"
                placeholder="e.g. 24AAACM1234A1Z5"
                value={form.taxId}
                onChange={(e) => setForm((prev) => ({ ...prev, taxId: e.target.value.toUpperCase() }))}
              />
              <Input
                label="Industry"
                placeholder="e.g. Retail Jewellery, Wholesale"
                value={form.industry}
                onChange={(e) => setForm((prev) => ({ ...prev, industry: e.target.value }))}
              />
            </div>
          </div>

          {/* Regional & Accounting Settings */}
          <div className="space-y-4">
            <h2 className="border-b border-border pb-2 text-xs font-semibold uppercase tracking-wider text-muted">
              Regional & Accounting Settings
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-charcoal">Country *</label>
                <select
                  className="h-10 w-full rounded-input border border-border bg-white px-3 text-sm text-charcoal focus:border-gold focus:outline-none"
                  value={form.countryCode}
                  onChange={(e) => handleCountryChange(e.target.value)}
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <Input
                label="Currency Code"
                placeholder="INR"
                maxLength={3}
                required
                value={form.currencyCode}
                onChange={(e) => setForm((prev) => ({ ...prev, currencyCode: e.target.value.toUpperCase().slice(0, 3) }))}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-charcoal">Financial Year Cycle *</label>
                <select
                  className="h-10 w-full rounded-input border border-border bg-white px-3 text-sm text-charcoal focus:border-gold focus:outline-none"
                  value={form.fiscalYearStart}
                  onChange={(e) => setForm((prev) => ({ ...prev, fiscalYearStart: e.target.value }))}
                >
                  {FISCAL_YEAR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <Input
                label="Timezone"
                placeholder="Asia/Kolkata"
                required
                value={form.timezone}
                onChange={(e) => setForm((prev) => ({ ...prev, timezone: e.target.value }))}
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted">
              Default Chart of Accounts & Financial Years are created automatically. Invite team members anytime in Settings → Team.
            </p>
            <Button
              type="submit"
              loading={loading}
              disabled={!isValid || loading}
              className="shrink-0 bg-gold hover:bg-gold-light text-white font-semibold shadow-sm"
            >
              {!loading && <CheckCircle2 className="mr-2 h-4 w-4" />}
              {loading ? "Creating Organisation..." : "Create Organisation"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
