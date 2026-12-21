"use client";
import { Lockup } from "@/components/Brand";
import { useApp } from "@/lib/context";
export default function ErrorView({ reset }: { reset: () => void }) {
  const { t } = useApp();
  return (
    <main className="shell stack">
      <div className="brandStatus">
        <Lockup />
      </div>
      <p role="alert">{t("Something went wrong")}</p>
      <button onClick={reset}>{t("Retry")}</button>
    </main>
  );
}
