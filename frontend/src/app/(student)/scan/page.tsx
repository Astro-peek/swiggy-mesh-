"use client";
import Image from "next/image";
import { useRef, useEffect, useState } from "react";
import { Camera, FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useApp, useMe, useRead, useTask } from "@/lib/context";
import { api, Failure } from "@/lib/api";
import { diet, periods, tags, fileError, trustedPreview } from "@/lib/time";
import type {
  ConfirmMenuItemInput as Item,
  DietPattern,
  MealPeriod,
} from "@/types/api";
import { State, Options } from "@/components/ui";
export default function Scanner() {
  const { t } = useApp(),
    { profile } = useMe(),
    router = useRouter(),
    task = useTask();
  const [id, select] = useState(""),
    [manual, write] = useState(false),
    [source, name] = useState(""),
    [rows, set] = useState<Item[]>([]),
    [file, pick] = useState<File>(),
    [url, preview] = useState(""),
    [fallback, warn] = useState(false);
  const control = useRef<AbortController | null>(null),
    [local, show] = useState(""),
    [revision, reset] = useState(0);
  useEffect(() => () => control.current?.abort(), []);
  useEffect(() => {
    if (!file || manual || id || file.type === "application/pdf") return;
    const uri = URL.createObjectURL(file);
    show(uri);
    return () => {
      URL.revokeObjectURL(uri);
      show("");
    };
  }, [file, manual, id]);
  function clearFile() {
    control.current?.abort();
    pick(undefined);
    reset((v) => v + 1);
    task.clear();
  }
  const draft = useRead("draft", "", id, !!id);
  useEffect(
    () => select(new URLSearchParams(location.search).get("uploadId") ?? ""),
    [],
  );
  useEffect(() => {
    if (draft.data) {
      set(draft.data.items);
      preview(trustedPreview(draft.data.signed_preview_url || ""));
      name(draft.data.upload.source_name);
    }
  }, [draft.data]);
  const campus_id = profile.campus_id!;
  function add() {
    set([
      ...rows,
      {
        dish_name: "",
        price_inr: 0,
        category: "main",
        diet_type: "veg",
        meal_period: "lunch",
        declared_allergens: [],
        allergen_data_verified: false,
        tags: [],
      },
    ]);
  }
  function edit(i: number, patch: Partial<Item>) {
    set(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  return (
    <>
      <h1>{t("Scan menu")}</h1>
      {!id && (
        <>
          <div className="row">
            <button
              className="chip"
              aria-pressed={!manual}
              onClick={() => write(false)}
            >
              {t("Upload")}
            </button>
            <button
              className="chip"
              aria-pressed={manual}
              onClick={() => {
                clearFile();
                write(true);
                if (!rows.length) add();
              }}
            >
              {t("Enter manually")}
            </button>
          </div>
          <label>
            {t("Mess or canteen name")}
            <input
              maxLength={120}
              value={source}
              onChange={(e) => name(e.target.value)}
            />
          </label>
        </>
      )}
      {!id && !manual ? (
        <div className="card">
          <div className="uploadArt">
            <FileUp size={36} />
            <b>{t("Choose menu")}</b>
            <Camera size={25} />
          </div>
          {[false, true].map((camera) => (
            <label className="filePick" key={String(camera) + revision}>
              {camera ? <Camera size={18} /> : <FileUp size={18} />}
              {camera ? t("Use camera") : "JPG, PNG, PDF · 10 MB"}
              <input
                type="file"
                accept={
                  camera
                    ? "image/jpeg,image/png"
                    : "image/jpeg,image/png,application/pdf"
                }
                capture={camera ? "environment" : undefined}
                disabled={task.busy}
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  clearFile();
                  if (chosen)
                    task.run(async () => {
                      const reason = await fileError(chosen, true);
                      if (reason) throw new Failure(reason);
                      pick(chosen);
                    });
                }}
              />
            </label>
          ))}
          <small>
            {t(
              "If the camera is unavailable, allow access in your browser or upload a saved photo.",
            )}
          </small>
          {file && (
            <>
              {local && (
                <Image
                  unoptimized
                  className="photo"
                  src={local}
                  width={360}
                  height={220}
                  alt={t("Preview")}
                />
              )}
              <div className="row between">
                <small>
                  {file.name} · {Math.ceil(file.size / 1024)} KB
                </small>
                <button className="plain" onClick={clearFile}>
                  {t("Remove file")}
                </button>
              </div>
            </>
          )}
          <button
            disabled={!source.trim() || !file || task.busy}
            onClick={() =>
              task.run(async () => {
                if (!file) return;
                const form = new FormData();
                form.set("file", file);
                form.set("source_name", source);
                form.set("campus_id", campus_id);
                try {
                  const ctl = new AbortController();
                  control.current = ctl;
                  const res = await api("upload", form, { signal: ctl.signal });
                  if (ctl.signal.aborted) return;
                  pick(undefined);
                  select(res.upload_id);
                  history.replaceState(
                    null,
                    "",
                    "/scan?uploadId=" + encodeURIComponent(res.upload_id),
                  );
                } catch (e) {
                  if (control.current?.signal.aborted) return;
                  if (
                    e instanceof Failure &&
                    e.code === "ERR_AI_UNAVAILABLE_FALLBACK"
                  ) {
                    clearFile();
                    write(true);
                    warn(true);
                    add();
                  } else throw e;
                }
              })
            }
          >
            {t("Extract dishes")}
          </button>
          {task.busy && (
            <>
              <progress aria-label={t("Upload")} />
              {t("Uploading and extracting dishes…")}
            </>
          )}
        </div>
      ) : (
        <>
          {fallback && (
            <p className="notice">{t("ERR_AI_UNAVAILABLE_FALLBACK")}</p>
          )}
          {id && <State {...draft} />}
          <p className="notice">
            {t("Check prices and allergens before publishing to your campus.")}
          </p>
          {id && draft.data && (
            <details open>
              <summary>{source}</summary>
              {url ? (
                draft.data.upload.mime_type === "application/pdf" ? (
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    {t("Preview")} PDF ↗
                  </a>
                ) : (
                  <Image
                    unoptimized
                    width={360}
                    height={280}
                    src={url}
                    className="photo"
                    alt={t("Preview")}
                  />
                )
              ) : (
                <p>{t("invalid")}</p>
              )}
              <button
                type="button"
                className="plain"
                onClick={() =>
                  task.run(async () =>
                    preview(
                      trustedPreview(
                        (await api("draft", undefined, { id }))
                          .signed_preview_url || "",
                      ),
                    ),
                  )
                }
              >
                {t("Refresh preview")}
              </button>
            </details>
          )}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              task.run(async () => {
                const items = rows.map(
                  ({
                    dish_name,
                    price_inr,
                    category,
                    diet_type,
                    meal_period,
                    declared_allergens,
                    allergen_data_verified,
                    tags: labels,
                  }) => ({
                    dish_name,
                    price_inr,
                    category,
                    diet_type,
                    meal_period,
                    declared_allergens: tags(declared_allergens.join(",")),
                    allergen_data_verified,
                    tags: tags(labels?.join(",") || ""),
                  }),
                );
                if (
                  items.some((row) =>
                    [...row.tags, ...row.declared_allergens].some(
                      (x) => x.length > 60,
                    ),
                  )
                )
                  throw new Failure("menuTagLimit");
                if (id) await api("confirm", { items }, { id });
                else
                  await api("manual", {
                    items,
                    source_name: source,
                    campus_id,
                  });
                sessionStorage.setItem("mess.published", "1");
                router.replace("/discover");
              });
            }}
          >
            {rows.map((r, i) => (
              <fieldset className="card" key={i}>
                <label>
                  {t("Dish name")}
                  <input
                    required
                    pattern=".*\S.*"
                    maxLength={160}
                    value={r.dish_name}
                    onChange={(e) => edit(i, { dish_name: e.target.value })}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label>
                    ₹
                    <input
                      type="number"
                      required
                      min="0"
                      max="5000"
                      step=".01"
                      value={r.price_inr}
                      onChange={(e) =>
                        edit(i, { price_inr: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label>
                    {t("Category")}
                    <input
                      required
                      maxLength={40}
                      value={r.category}
                      onChange={(e) => edit(i, { category: e.target.value })}
                    />
                  </label>
                  <label>
                    {t("Diet")}
                    <select
                      value={r.diet_type}
                      onChange={(e) =>
                        edit(i, { diet_type: e.target.value as DietPattern })
                      }
                    >
                      <Options items={diet} />
                    </select>
                  </label>
                  <label>
                    {t("Meal")}
                    <select
                      value={r.meal_period}
                      onChange={(e) =>
                        edit(i, { meal_period: e.target.value as MealPeriod })
                      }
                    >
                      <Options items={periods} />
                    </select>
                  </label>
                </div>
                <label>
                  {t("Allergens")}
                  <input
                    value={r.declared_allergens.join(",")}
                    onChange={(e) =>
                      edit(i, { declared_allergens: e.target.value.split(",") })
                    }
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={r.allergen_data_verified}
                    onChange={(e) =>
                      edit(i, { allergen_data_verified: e.target.checked })
                    }
                  />
                  {t("Allergens verified on menu")}
                </label>
                <label>
                  {t("Tags")}
                  <input
                    value={r.tags?.join(",") || ""}
                    onChange={(e) =>
                      edit(i, { tags: e.target.value.split(",") })
                    }
                  />
                </label>
                <button
                  type="button"
                  className="plain"
                  onClick={() => set(rows.filter((_, j) => i !== j))}
                >
                  {t("Remove")}
                </button>
              </fieldset>
            ))}
            <button
              type="button"
              className="soft"
              disabled={rows.length >= 200}
              onClick={add}
            >
              + {t("Add dish")}
            </button>
            <small>{t("Unconfirmed drafts never appear in search.")}</small>
            <button disabled={!source.trim() || !rows.length || task.busy}>
              {t("Confirm & publish to campus")}
            </button>
          </form>
        </>
      )}
      <State {...task} />
    </>
  );
}
