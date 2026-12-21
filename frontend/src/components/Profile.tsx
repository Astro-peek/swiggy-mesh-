"use client";
import { useEntrance } from "@/lib/motion";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useApp, useMe, useTask, useRead } from "@/lib/context";
import { api, Failure } from "@/lib/api";
import { day, campus, campusName, diet, tags } from "@/lib/time";
import { State, Modal } from "./ui";
import type { DietPattern } from "@/types/api";
export default function Profile({
  onboarding = false,
}: {
  onboarding?: boolean;
}) {
  const { profile: p, taste_profile: f } = useMe(),
    { t, refresh, logout } = useApp(),
    plans = useRead("plans"),
    task = useTask(),
    router = useRouter();
  const [step, next] = useState(1),
    [del, confirm] = useState(false),
    [saved, done] = useState(false),
    [adult, age] = useState(p.is_adult_verified);
  const success = useEntrance<HTMLParagraphElement>(Number(saved), "success");
  const form = useEntrance<HTMLFormElement>(step);
  const show = (n: number) => !onboarding || step === n;
  return (
    <>
      <div className="row between">
        <h1>{onboarding ? t("Set up your meals") : t("Profile")}</h1>
      </div>
      {onboarding ? (
        <div className="setup">
          <div className="row between">
            <b>
              {t("Setup")} · {step} / 3
            </b>
            <span>
              {t(["Campus", "Age verification", "Taste profile"][step - 1])}
            </span>
          </div>
          <progress aria-label={t("Setup")} value={step} max={3} />
          <div
            className="row between"
            style={{ marginTop: "10px", fontSize: "12px" }}
          >
            {["Campus", "Age verification", "Taste profile"].map(
              (label, idx) => (
                <span
                  key={label}
                  style={{
                    color: step >= idx + 1 ? "var(--pressed)" : "var(--muted)",
                    fontWeight: step === idx + 1 ? 600 : 400,
                  }}
                >
                  0{idx + 1}. {t(label)}
                </span>
              ),
            )}
          </div>
        </div>
      ) : (
        <div className="row accountHead">
          <b aria-hidden>{p.full_name?.trim()[0]?.toUpperCase() || "M"}</b>
          <div>
            <h2>{p.full_name || t("student")}</h2>
            <small>
              {campusName} · {t(p.role)}
            </small>
          </div>
        </div>
      )}
      <form
        ref={form}
        className="stack"
        onChange={() => done(false)}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget),
            get = (s: string) => String(fd.get(s) ?? "").trim();
          task.run(async () => {
            if (step === 1 && onboarding) {
              next(2);
              return;
            }
            if (!onboarding || step === 3) {
              const lists = [
                tags(get("allergens")),
                tags(get("likes")),
                tags(get("avoids")),
              ];
              if (
                lists.some(
                  (list, i) =>
                    list.length > (i === 0 ? 25 : 30) ||
                    list.some((x) => x.length > 60),
                )
              )
                throw new Failure("tagLimit");
            }
            if (step !== 3) {
              const { profile } = await api("profile", {
                full_name: get("name"),
                campus_id: campus,
                default_drop_point_id: get("point"),
                ...(p.date_of_birth ? {} : { date_of_birth: get("dob") }),
              });
              age(profile.is_adult_verified);
            }
            if (onboarding && step === 2) {
              next(3);
              return;
            }
            await api("taste", {
              diet_pattern: get("diet") as DietPattern,
              budget_per_meal_inr: Number(get("budget")),
              declared_allergens: tags(get("allergens")),
              liked_tags: tags(get("likes")),
              disliked_tags: tags(get("avoids")),
              location_consent: fd.has("consent"),
            });
            await refresh();
            done(true);
            if (onboarding) {
              sessionStorage.setItem("mess.setup", "1");
              router.replace("/discover");
            }
          });
        }}
      >
        <fieldset className={show(1) ? "card" : "hidden"}>
          <h2>{t("Campus")}</h2>
          {onboarding && (
            <p>
              {t("Welcome to Mess+. Choose where you’ll collect your meals.")}
            </p>
          )}
          <label>
            {t("Full name")}
            <input
              name="name"
              required={show(1)}
              pattern=".*\S.*"
              maxLength={120}
              defaultValue={p.full_name ?? ""}
            />
          </label>
          <label>
            {t("Campus")}
            <select>
              <option>{campusName}</option>
            </select>
          </label>
          <State {...plans} />
          {plans.data &&
            !plans.data.drop_points.some((x) => x.campus_id === campus) && (
              <p role="alert">{t("ERR_NOT_FOUND")}</p>
            )}
          {plans.data && (
            <label>
              {t("Drop point")}
              <select
                name="point"
                required={show(1)}
                defaultValue={p.default_drop_point_id ?? ""}
              >
                <option value="">—</option>
                {plans.data.drop_points
                  .filter((x) => x.campus_id === campus)
                  .map((x) => (
                    <option value={x.id} key={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </fieldset>
        <fieldset className={show(2) ? "card" : "hidden"}>
          <h2>{t("Age verification")}</h2>
          <label>
            {t("Date of birth")}
            <input
              name="dob"
              type="date"
              max={day()}
              defaultValue={p.date_of_birth ?? ""}
              readOnly={Boolean(p.date_of_birth)}
              required={show(2)}
            />
          </label>
          <small>
            {t(
              "Targeted offers and taste suggestions require verified adult status.",
            )}
          </small>
        </fieldset>
        <fieldset className={show(3) ? "card" : "hidden"}>
          <h2>{t("Taste profile")}</h2>
          <small>{t(adult ? "Adult verified" : "Standard account")}</small>
          <fieldset>
            <legend>{t("Diet")}</legend>
            <div className="grid2 diet">
              {diet.map((d) => (
                <label key={d}>
                  <input
                    type="radio"
                    name="diet"
                    value={d}
                    defaultChecked={d === (f?.diet_pattern ?? "veg")}
                  />
                  {t(d)}
                </label>
              ))}
            </div>
          </fieldset>
          <label>
            {t("Budget per meal (₹)")}
            <input
              name="budget"
              required={show(3)}
              type="number"
              min="40"
              max="1000"
              defaultValue={f?.budget_per_meal_inr ?? 120}
            />
          </label>
          <small>{t("Separate items with commas")}</small>
          {(
            [
              ["allergens", t("Allergens"), f?.declared_allergens],
              ["likes", t("I like"), f?.liked_tags],
              ["avoids", t("I dislike"), f?.disliked_tags],
            ] as const
          ).map(([name, label, vals]) => (
            <label key={name}>
              {label}
              <input name={name} defaultValue={vals?.join(", ")} />
            </label>
          ))}
          <label className="check">
            <input
              name="consent"
              type="checkbox"
              defaultChecked={f?.location_consent}
            />
            {t("Use campus location for nearby meals")}
          </label>
        </fieldset>
        {onboarding && step === 3 && !f && (
          <label className="check">
            <input type="checkbox" required />
            {t("I agree to save these preferences for meal recommendations.")}
          </label>
        )}
        <State {...task} />
        {saved && (
          <p ref={success} role="status" className="notice success">
            {t("Saved")}
          </p>
        )}
        {step > 1 && (
          <button type="button" className="soft" onClick={() => next(step - 1)}>
            {t("Back")}
          </button>
        )}
        <button
          disabled={
            task.busy ||
            !plans.data?.drop_points.some((x) => x.campus_id === campus)
          }
        >
          {onboarding && step < 3 ? t("Continue") : t("Save preferences")}
        </button>
      </form>
      <button className="plain" onClick={logout}>
        {t("Sign out")}
      </button>
      {!onboarding && (
        <>
          <h2>{t("Privacy & data")} · DPDP</h2>
          <button className="destructive" onClick={() => confirm(true)}>
            {t("Delete my data")}
          </button>
        </>
      )}
      {del && (
        <Modal
          title={t("Permanently delete profile, menus and photos?")}
          close={() => confirm(false)}
        >
          <State {...task} />
          <button
            className="destructive"
            disabled={task.busy}
            onClick={() =>
              task.run(async () => {
                if ((await api("erase", { confirm: true })).deleted)
                  await logout();
              })
            }
          >
            {t("Delete my data")}
          </button>
        </Modal>
      )}
    </>
  );
}
