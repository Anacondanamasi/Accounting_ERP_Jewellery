import { invoiceService } from "@/services/invoiceService";
import { toast } from "sonner";

/**
 * Extracts a human-readable error message from a failed Axios blob response.
 */
async function extractBlobErrorMessage(err: any): Promise<string> {
  try {
    const data = err?.response?.data;
    if (data instanceof Blob) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      return parsed?.error?.message || parsed?.message || "Failed to download PDF. Please try again.";
    }
    return data?.error?.message || data?.message || err?.userMessage || "Failed to download PDF. Please try again.";
  } catch {
    return err?.userMessage || "Failed to download PDF. Please try again.";
  }
}

/**
 * Directly downloads the official GST Tax Invoice PDF from backend
 * without opening a print dialog or new tab.
 */
export const downloadInvoicePdf = async (id: number, invoiceNo?: string): Promise<boolean> => {
  const toastId = `pdf-dl-${id}`;
  try {
    toast.loading("Generating and downloading PDF...", { id: toastId });
    const blob = await invoiceService.getPdf(id);
    if (!blob || blob.size === 0) {
      throw new Error("Received empty PDF file");
    }
    const safeName = (invoiceNo || `invoice-${id}`).replace(/[^a-zA-Z0-9._-]/g, "_");
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    toast.success("PDF downloaded successfully", { id: toastId });
    return true;
  } catch (err: any) {
    console.error("PDF download failed:", err);
    const message = await extractBlobErrorMessage(err);
    toast.error(message, { id: toastId });
    return false;
  }
};
