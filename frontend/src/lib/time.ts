export const day = (offset = 0, now = Date.now()) =>
  new Date(now + 19800000 + offset * 86400000).toISOString().slice(0, 10);
export const stamp = (iso?: string | null) =>
  iso
    ? new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(iso)) + " IST"
    : "—";
export const countdown = (iso: string, now: number) => {
  const sec = Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000));
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
};
export const tags = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
export const validFile = (file: File, menu = false) =>
  file.size === 0
    ? "fileType"
    : file.size > 10485760
      ? "ERR_FILE_TOO_LARGE"
      : ![
            "image/jpeg",
            "image/png",
            ...(menu ? ["application/pdf"] : []),
          ].includes(file.type)
        ? "fileType"
        : "";
export const diet = ["veg", "vegan", "jain", "eggetarian", "non_veg"] as const;
export const periods = [
  "breakfast",
  "lunch",
  "snacks",
  "dinner",
  "all_day",
] as const;
export const campus = "11111111-1111-4111-8111-111111111101";
export const campusName = "IIT Campus Pilot Zone";
export const studentPaths = [
  "/discover",
  "/onboarding",
  "/subscriptions",
  "/games",
  "/wallet",
  "/scan",
  "/support",
  "/profile",
];
export function destination(role: string, ready: boolean, next: string | null) {
  if (role === "partner" || role === "ops") return "/" + role;
  if (!ready) return "/onboarding";
  return next &&
    studentPaths.includes(next.split("?")[0]) &&
    !next.includes("\\")
    ? next
    : "/discover";
}

// Basic browser check only. Server must parse and validate the whole file.
export async function fileError(file: File, menu = false) {
  const error = validFile(file, menu);
  if (error) return error;
  const signatures: Record<string, number[]> = {
    "application/pdf": [37, 80, 68, 70, 45],
    "image/png": [137, 80, 78, 71, 13, 10, 26, 10],
    "image/jpeg": [255, 216, 255],
  };
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  return signatures[file.type].every((b, i) => bytes[i] === b)
    ? ""
    : "fileType";
}
export function trustedPreview(value: string) {
  try {
    const url = new URL(value, location.origin);
    const allowed = [
      location.origin,
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_API_BASE_URL,
    ]
      .filter(Boolean)
      .map((x) => new URL(x!).origin);
    return allowed.includes(url.origin) && !url.username && !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}
