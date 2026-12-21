export function normalizePhone(value: string) {
  const stripped = value.trim().replace(/[\s()-]/g, "");
  const number = stripped.startsWith("+") ? stripped : "+91" + stripped;
  return /^\+[1-9]\d{7,14}$/.test(number) &&
    (!number.startsWith("+91") || number.length === 13)
    ? number
    : "";
}
export function masked(number: string) {
  return "•••••• " + number.slice(-4);
}
export function digits(value: string) {
  return value.replace(/\D/g, "").slice(0, 6);
}
export function authCode(
  err: { code?: string; status?: number; name?: string },
  verify = false,
) {
  if (err.status === 429 || err.code?.includes("rate_limit"))
    return "ERR_RATE_LIMITED";
  if (
    err.name === "AuthRetryableFetchError" ||
    err.status === 0 ||
    Number(err.status) >= 500
  )
    return "network";
  if (err.code === "otp_expired") return "otpExpired";
  return verify ? "otp" : "otpSend";
}
