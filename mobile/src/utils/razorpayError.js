/**
 * Extracts a clean, user-friendly message from Razorpay Android/iOS SDK or API errors.
 * Returns null if the user simply cancelled the checkout sheet (code === 2).
 */
export const formatRazorpayError = (err, fallback = 'Payment was cancelled or could not be authenticated. Please try again.') => {
  if (!err || err?.code === 2) return null;

  const apiMsg = err?.response?.data?.message;
  if (apiMsg) return apiMsg;

  let rawDesc = err?.description;
  if (typeof rawDesc === 'string') {
    const trimmed = rawDesc.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        const rzpErr = parsed?.error || parsed;
        if (rzpErr?.step === 'payment_authentication' || rzpErr?.source === 'customer') {
          return fallback;
        }
        if (rzpErr?.description && rzpErr.description !== 'undefined') {
          return rzpErr.description;
        }
        return fallback;
      } catch {
        // Fall through if not valid JSON
      }
    }
    if (trimmed && trimmed !== 'undefined') {
      return trimmed;
    }
  }

  return fallback;
};
