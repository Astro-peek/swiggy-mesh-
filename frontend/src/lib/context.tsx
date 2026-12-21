"use client";
import {
  createContext,
  useEffect,
  useState,
  useContext,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { GetMeResponse, PreferredLang } from "@/types/api";
import { auth, api, resetSession, Failure, type Op, type Output } from "./api";
import { BrandLoader, Lockup } from "@/components/Brand";
import { destination, studentPaths } from "./time";
import en from "@/i18n/en.json";
async function hindiDictionary() {
  return (await import("@/i18n/hi.json")).default;
}
type State = {
  me: GetMeResponse | null;
  lang: PreferredLang;
  t: (s: string) => string;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  language: () => void;
};
const Context = createContext<State | null>(null);
export const useApp = () => useContext(Context)!;
export function useMe() {
  return useApp().me!;
}
export function Provider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<GetMeResponse | null>(null),
    [offline, setOffline] = useState(false),
    [loaded, setLoaded] = useState(false),
    [hi, setHindi] = useState<Record<string, string>>(),
    [lang, setLang] = useState<PreferredLang>("en"),
    [error, setError] = useState(""),
    [warning, setWarning] = useState(false);
  const route = usePathname(),
    router = useRouter(),
    current = useRef(""),
    version = useRef(0);
  const dictionary: Record<string, string> = lang === "hi" && hi ? hi : en;
  const t = useCallback(
    (s: string) =>
      Object.hasOwn(dictionary, s) ? dictionary[s] : s.replaceAll("_", " "),
    [dictionary],
  );
  const refresh = useCallback(async () => {
    const n = ++version.current;
    try {
      const next = await api("me", undefined);
      if (n !== version.current) return;
      if (
        !next.profile ||
        !["student", "partner", "ops"].includes(next.profile.role) ||
        current.current !== next.profile.id
      )
        throw new Failure("ERR_FORBIDDEN");
      const wantsHindi = next.profile.preferred_lang === "hi";
      const translations = wantsHindi
        ? await hindiDictionary().catch(() => null)
        : null;
      if (n !== version.current) return;
      if (translations) setHindi(translations);
      if (wantsHindi && !translations) setWarning(true);
      setMe(next);
      setLang(translations ? "hi" : "en");
      setError("");
    } catch (e) {
      if (n === version.current)
        setError(e instanceof Failure ? e.code : "network");
    } finally {
      if (n === version.current) setLoaded(true);
    }
  }, []);
  const logout = useCallback(async () => {
    version.current++;
    current.current = "";
    setMe(null);
    setError("");
    setLoaded(true);
    resetSession();
    try {
      await auth().signOut({ scope: "local" });
    } finally {
      router.replace("/login");
    }
  }, [router]);
  useEffect(() => {
    let active = true;
    function expire(e: Event) {
      const deleted = Boolean(
        (e as CustomEvent<{ deleted?: boolean }>).detail?.deleted,
      );
      sessionStorage.setItem("mess.expired", deleted ? "deleted" : "1");
      void logout();
    }
    window.addEventListener("expired", expire);
    window.addEventListener("reconcile", refresh);
    let unsub: () => void = () => {};
    try {
      const { data } = auth().onAuthStateChange((event, s) => {
        if (!active) return;
        const id = s?.user.id ?? "";
        if (event === "SIGNED_OUT") {
          if (current.current) resetSession();
          current.current = "";
          version.current++;
          setMe(null);
          setError("");
          setLoaded(true);
          setWarning(false);
          setLang("en");
          return;
        }
        if (id && id !== current.current) {
          if (current.current) resetSession();
          current.current = id;
          version.current++;
          setMe(null);
          setError("");
          setLoaded(false);
          setWarning(false);
          setTimeout(() => {
            if (active && current.current === id) void refresh();
          }, 0);
        } else if (event === "INITIAL_SESSION" && !id) {
          setLoaded(true);
        }
      });
      unsub = () => data.subscription.unsubscribe();
    } catch {
      setError("configuration");
      setLoaded(true);
    }
    return () => {
      active = false;
      unsub();
      window.removeEventListener("expired", expire);
      window.removeEventListener("reconcile", refresh);
    };
  }, [refresh, logout]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  useEffect(() => {
    const title: Record<string, string> = {
      "/login": "Sign in",
      "/signup": "Sign up",
      "/onboarding": "Setup",
      "/discover": "Home",
      "/scan": "Scan",
      "/subscriptions": "Meal plans",
      "/wallet": "Wallet",
      "/games": "Games",
      "/profile": "Profile",
      "/support": "Help",
      "/partner": "partner",
      "/ops": "ops",
    };
    document.title =
      "Swiggy Mess+ | " +
      (route === "/"
        ? t("Smarter meals. Better campus life.")
        : t(title[route] ?? "404"));
  }, [route, lang, t]);
  const unknown = ![
    ...studentPaths,
    "/ops",
    "/partner",
    "/",
    "/login",
    "/signup",
  ].includes(route);
  const isPublic = route === "/" || route === "/login" || route === "/signup";
  const ready = !!(
    me?.taste_profile &&
    me.profile.campus_id &&
    me.profile.default_drop_point_id &&
    me.profile.date_of_birth
  );
  const home = destination(me?.profile.role ?? "", ready, null);
  const denied =
    !!me &&
    (me.profile.role === "student"
      ? route === "/ops" ||
        route === "/partner" ||
        (!ready && route !== "/onboarding")
      : route !== home);
  useEffect(() => {
    if (unknown || !loaded || error) return;
    if (!me && !isPublic)
      router.replace(
        "/login?next=" + encodeURIComponent(route + location.search),
      );
    if (me && (denied || isPublic))
      router.replace(
        destination(
          me.profile.role,
          ready,
          new URLSearchParams(location.search).get("next"),
        ),
      );
  }, [loaded, error, me, isPublic, denied, router, route, ready, unknown]);
  async function language() {
    const user = current.current;
    const preferred_lang = lang === "en" ? "hi" : "en";
    if (preferred_lang === "hi" && !hi) {
      const messages = await hindiDictionary().catch(() => null);
      if (user !== current.current) return;
      if (!messages) {
        setWarning(true);
        return;
      }
      setHindi(messages);
    }
    setLang(preferred_lang);
    setWarning(false);
    if (me)
      try {
        await api("profile", { preferred_lang });
      } catch {
        if (user !== current.current) return;
        setWarning(true);
        setLang(lang);
      }
  }
  return (
    <Context.Provider value={{ me, t, lang, language, refresh, logout }}>
      {offline && (
        <p className="notice danger text-center" role="alert">
          {t("offline")}
        </p>
      )}
      {warning && <p role="alert">{t("Language could not be saved")}</p>}
      {unknown ? (
        children
      ) : error && (!isPublic || current.current) ? (
        <main className="shell stack">
          <div className="brandStatus">
            <Lockup />
          </div>
          <p role="alert">{t(error)}</p>
          <button onClick={() => location.reload()}>{t("Retry")}</button>
          {current.current && <button onClick={logout}>{t("Sign out")}</button>}
        </main>
      ) : (isPublic && !me) || (loaded && me && !denied) ? (
        <div key={me?.profile.id || "public"}>{children}</div>
      ) : (
        <BrandLoader label={t("Loading…")} />
      )}
    </Context.Provider>
  );
}
export function useTask() {
  const [error, setError] = useState<Failure>(),
    [busy, setBusy] = useState(false),
    lock = useRef(false);
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Failure ? e : new Failure("network"));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  return { run, busy, error, clear: () => setError(undefined) };
}
type ReadOp = {
  [K in Op]: (typeof import("./api").endpoints)[K][0] extends "GET" ? K : never;
}[Op];
export function useRead<K extends ReadOp>(
  op: K,
  query = "",
  id = "",
  enabled = true,
) {
  const [data, set] = useState<Output<K>>(),
    [error, fail] = useState<Failure>(),
    [revision, reload] = useState(0),
    [busy, loading] = useState(true);
  const retry = useCallback(() => reload((n) => n + 1), []);
  useEffect(() => {
    if (!enabled) return;
    const c = new AbortController();
    loading(true);
    fail(undefined);
    api(op, undefined, { query, id, signal: c.signal })
      .then((v) => {
        if (!c.signal.aborted) set(v);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e);
      })
      .finally(() => {
        if (!c.signal.aborted) loading(false);
      });
    return () => c.abort();
  }, [op, query, id, revision, enabled]);
  useEffect(() => {
    window.addEventListener("reconcile", retry);
    return () => window.removeEventListener("reconcile", retry);
  }, [retry]);
  return { data, error, busy: enabled && busy, retry, set };
}
export function useClock() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
export function useTransaction() {
  const key = useRef({ body: "", id: "" });
  return (payload: object) => {
    const body = JSON.stringify(payload);
    if (body !== key.current.body)
      key.current = { body, id: crypto.randomUUID() };
    return key.current.id;
  };
}
