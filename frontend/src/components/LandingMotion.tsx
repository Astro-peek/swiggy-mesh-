"use client";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { RefObject } from "react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

export default function LandingMotion({
  root,
}: {
  root: RefObject<HTMLDivElement | null>;
}) {
  useGSAP(
    () => {
      const media = gsap.matchMedia();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        const el = root.current;
        if (!el) return;
        const q = gsap.utils.selector(el);

        if (scrollY < 80) {
          gsap
            .timeline({ defaults: { ease: "power3.out" } })
            .from(q(".intro > :not(h1),.intro h1 span"), {
              opacity: 0.45,
              y: 16,
              duration: 0.62,
              stagger: 0.06,
              clearProps: "transform,opacity",
            })
            .from(
              q(".platter img"),
              {
                clipPath: "inset(0% 0% 18% 0% round 20%)",
                opacity: 0.7,
                scale: 0.95,
                y: 18,
                duration: 0.8,
                clearProps: "transform,opacity,clipPath",
              },
              0,
            );
        }

        let floatTween: gsap.core.Tween | undefined;
        if (matchMedia("(hover: hover) and (pointer: fine)").matches) {
          floatTween = gsap.to(q(".foodFloat"), {
            y: -7,
            duration: 7,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
          });
          ScrollTrigger.create({
            trigger: el.querySelector(".mast"),
            start: "top bottom",
            end: "bottom top",
            onToggle: (state) => floatTween?.paused(!state.isActive),
          });
        }

        gsap.to(q(".platter"), {
          y: 28,
          ease: "none",
          scrollTrigger: {
            trigger: el.querySelector(".mast"),
            start: "top top",
            end: "bottom top",
            scrub: true,
          },
        });

        for (const section of q("[data-reveal]")) {
          gsap.from(section.children, {
            opacity: 0.45,
            y: 16,
            stagger: 0.06,
            duration: 0.45,
            ease: "power2.out",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: section,
              start: "top 92%",
              once: true,
            },
          });
        }

        for (const label of el.querySelectorAll<HTMLElement>("[data-saving]")) {
          const total = Number(label.dataset.saving);
          const amount = { value: 0 };
          gsap.to(amount, {
            value: total,
            duration: 0.52,
            ease: "power2.out",
            scrollTrigger: { trigger: label, start: "top 95%", once: true },
            onUpdate: () => {
              label.textContent = String(Math.round(amount.value));
            },
          });
        }
        el.dataset.motion = "active";
        return () => {
          floatTween?.kill();
          for (const label of el.querySelectorAll<HTMLElement>("[data-saving]"))
            label.textContent = label.dataset.saving ?? "";

          delete el.dataset.motion;
        };
      });
      return () => media.revert();
    },
    { scope: root },
  );
  return null;
}
