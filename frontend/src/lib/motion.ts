"use client";
import { useEffect, useRef } from "react";
// Skip the animation runtime for reduced-motion users.
const motion = () => import("motion/mini");

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function useEntrance<T extends HTMLElement>(
  key: string | number,
  kind: "step" | "modal" | "card" | "success" = "step",
) {
  const element = useRef<T>(null);
  useEffect(() => {
    const target = element.current;
    if (!target || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    let closed = false;
    let cancel = () => {};
    const start = performance.now();
    void motion()
      .then(({ animate }) => {
        if (
          closed ||
          !target.isConnected ||
          preference.matches ||
          performance.now() - start > 300
        )
          return;
        const player = animate(
          target,
          {
            opacity: [kind === "modal" ? 0.1 : 0.45, 1],
            transform: [
              kind === "success"
                ? "scale(0.97)"
                : kind === "card"
                  ? "translateX(10px)"
                  : kind === "modal"
                    ? "translateY(14px) scale(0.985)"
                    : "translateY(10px)",
              "none",
            ],
          },
          { duration: kind === "modal" ? 0.26 : 0.22, ease: EASE },
        );
        cancel = () => player.cancel();
      })
      .catch(() => {});
    const stop = () => {
      closed = true;
      cancel();
    };
    preference.addEventListener("change", stop);
    return () => {
      preference.removeEventListener("change", stop);
      stop();
    };
  }, [key, kind]);
  return element;
}

// Selection feedback targets the pressed control, independently of the sheet it opens.
export function selectionFeedback(target: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const start = performance.now();
  void motion()
    .then(({ animate }) => {
      if (!target.isConnected || performance.now() - start > 180) return;
      const player = animate(
        target,
        { opacity: [0.6, 1] },
        { duration: 0.2, ease: EASE },
      );
      player.finished.then(() => player.cancel()).catch(() => {});
    })
    .catch(() => {});
}
