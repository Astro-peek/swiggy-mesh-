"use client";
import { Food, foodFor } from "@/components/Brand";
import { useEntrance } from "@/lib/motion";
import { useRef, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bean,
  Coffee,
  Candy,
  Soup,
  Pizza,
  Salad,
  Flame,
  BookOpen,
  LayoutGrid,
  Utensils,
} from "lucide-react";
import { useMe, useRead, useApp, useTask, useClock } from "@/lib/context";
import { api } from "@/lib/api";
import { day, countdown } from "@/lib/time";
import type {
  StartGameResponse as Game,
  SubmitGameResponse,
  SanitizedMemoryMatchDeck,
  SpinThaliResponse,
} from "@/types/api";
import { State, Empty, Options } from "@/components/ui";
import {
  CoinBurst,
  CountUp,
  SkeletonCards,
  SpinWheel,
} from "@/components/Polish";
function Memory({
  deck,
  done,
}: {
  deck: SanitizedMemoryMatchDeck;
  done: (ids: string[]) => void;
}) {
  const { t } = useApp(),
    [cards] = useState(() => {
      const list = [...deck.pairs, ...deck.pairs];
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[j], list[i]] = [list[i], list[j]];
      }
      return list;
    });
  const [open, flip] = useState<number[]>([]),
    [matched, save] = useState<string[]>([]),
    [moves, count] = useState(0);
  useEffect(() => {
    if (open.length === 2) {
      const timer = setTimeout(() => flip([]), 650);
      return () => clearTimeout(timer);
    }
  }, [open]);
  function pick(i: number) {
    if (open.includes(i) || open.length >= 2) return;
    if (!open.length) {
      flip([i]);
      return;
    }
    count(moves + 1);
    if (cards[open[0]].pair_id === cards[i].pair_id) {
      const ids = [...matched, cards[i].pair_id];
      save(ids);
      flip([]);
      if (ids.length === deck.pairs.length) done(ids);
    } else flip([...open, i]);
  }
  return (
    <>
      <small>
        {t("Moves")} {moves}
      </small>
      <div className="board">
        {cards.map((c, i) => {
          const Icon = [Bean, Coffee, Candy, Soup, Pizza, Salad][
            deck.pairs.findIndex((p) => p.pair_id === c.pair_id) % 6
          ];
          return (
            <button
              className="soft"
              key={i}
              disabled={matched.includes(c.pair_id)}
              onClick={() => pick(i)}
            >
              {open.includes(i) || matched.includes(c.pair_id) ? (
                <>
                  <Icon />
                  {c.label}
                </>
              ) : (
                t("Card") + " " + (i + 1)
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
function Play({ game: g, exit }: { game: Game; exit: () => void }) {
  const { t, refresh } = useApp(),
    { profile } = useMe(),
    task = useTask(),
    now = useClock(),
    [start] = useState(() => performance.now()),
    [began] = useState(Date.now);
  const [answers, save] = useState<Record<string, string | number>>({}),
    [pairs, set] = useState<string[]>(),
    [result, finish] = useState<SubmitGameResponse>(),
    [timer, select] = useState("standard"),
    [accepted, ack] = useState<boolean>();
  const memory = g.game_type === "memory_match",
    idx = Object.keys(answers).length,
    q = g.questions_sanitized[idx],
    done = memory ? !!pairs : !q;
  const seconds = Math.max(0, Math.floor((now - began) / 1000)),
    limit = (memory ? 90 : 60) * (timer === "relaxed" ? 2 : 1);
  const swipe = useRef<number | null>(null),
    question = useEntrance<HTMLElement>(idx, "card"),
    reward = useEntrance<HTMLDivElement>(
      result ? "earned" : "waiting",
      "success",
    );
  if (result)
    return (
      <div
        ref={reward}
        className="card streak"
        style={{ position: "relative", overflow: "visible" }}
      >
        {result.coins_awarded > 0 && <CoinBurst trigger={result.session_id} />}
        <h2>
          {result.score} / {result.max_score} · +
          <CountUp value={result.coins_awarded} /> {t("Coins")}
        </h2>
        {result.is_practice && <p>{t("practice")}</p>}
        {result.cap_reached && <p>{t("ERR_DAILY_COIN_CAP")}</p>}
        <p>
          {t("Balance")} <CountUp value={result.new_balance} /> · {t("Streak")}{" "}
          {result.streak.current_activity_streak}
        </p>
        {profile.is_adult_verified &&
          result.taste_suggestion &&
          accepted === undefined && (
            <>
              <p>{result.taste_suggestion.prompt}</p>
              <div className="row">
                {[true, false].map((accept) => (
                  <button
                    key={String(accept)}
                    disabled={task.busy}
                    onClick={() =>
                      task.run(async () => {
                        const r = await api("suggest", {
                          session_id: result.session_id,
                          accept,
                        });
                        ack(r.accepted);
                        await refresh();
                      })
                    }
                  >
                    {accept ? t("Add") : t("No thanks")}
                  </button>
                ))}
              </div>
            </>
          )}
        {accepted && <p role="status">{t("Saved")}</p>}
        <State {...task} />
        <Link href="/wallet">{t("Wallet")} →</Link>
        <button className="soft" onClick={exit}>
          {t("Games")}
        </button>
      </div>
    );
  return (
    <section ref={question} className="card">
      <div className="row between">
        <h2>{t(g.game_type)}</h2>
        {!memory && idx > 0 && (
          <span className="badge">
            {t("Combo")} ×{idx}
          </span>
        )}
      </div>
      {g.is_practice && <p className="badge">{t("practice")}</p>}
      {g.game_type !== "this_or_that" && (
        <div className="stack" style={{ gap: 8 }}>
          <label>
            {t("Timer")}
            <select value={timer} onChange={(e) => select(e.target.value)}>
              <Options items={["standard", "relaxed", "off"]} />
            </select>
            {timer !== "off" &&
              (seconds >= limit
                ? t("Time up · keep playing at your pace")
                : limit - seconds + "s")}
          </label>
          {timer !== "off" && (
            <div className="timerTrack" aria-hidden="true">
              <div
                className={
                  seconds / limit > 0.8
                    ? "timerFill crit"
                    : seconds / limit > 0.55
                      ? "timerFill warn"
                      : "timerFill"
                }
                style={{
                  width: `${Math.max(0, Math.min(100, ((limit - seconds) / limit) * 100))}%`,
                }}
              />
            </div>
          )}
        </div>
      )}
      {!memory && (
        <progress
          aria-label={t("Progress")}
          value={idx}
          max={g.questions_sanitized.length}
        />
      )}
      {q && "pairs" in q ? (
        <Memory deck={q} done={set} />
      ) : q && "q" in q ? (
        <>
          <h3>
            {idx + 1}. {q.q}
          </h3>
          {q.options.map((x, i) => (
            <button
              className="soft"
              key={q.id + i}
              onClick={() => save({ ...answers, [q.id]: i })}
            >
              {x}
            </button>
          ))}
        </>
      ) : q && "a" in q ? (
        <>
          <p className="muted">{t("Tap a dish or swipe left or right.")}</p>
          <div
            className="grid2 duel"
            onTouchStart={(e) => (swipe.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              if (swipe.current === null) return;
              const delta = e.changedTouches[0].clientX - swipe.current;
              swipe.current = null;
              if (Math.abs(delta) > 60)
                save({ ...answers, [q.id]: delta < 0 ? "a" : "b" });
            }}
          >
            {(["a", "b"] as const).map((k) => (
              <button
                className="soft min-h-32"
                key={q.id + k}
                onClick={() => save({ ...answers, [q.id]: k })}
              >
                {foodFor(q[k]) && <Food name={foodFor(q[k])!} small />}
                {q[k]}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {done && (
        <button
          disabled={task.busy || seconds < (memory ? 4 : 3)}
          onClick={() =>
            task.run(async () => {
              const response = await api("submit", {
                session_id: g.session_id,
                client_elapsed_ms: Math.floor(performance.now() - start),
                answers: memory ? { matched_pairs: pairs } : answers,
              });
              finish(response);
              await refresh();
            })
          }
        >
          {g.is_practice ? t("Finish") : t("Claim coins")}
        </button>
      )}
      <State {...task} />
      <button className="plain" onClick={exit}>
        {t("Back")}
      </button>
    </section>
  );
}
export default function Games() {
  const { t, refresh } = useApp(),
    hub = useRead("hub"),
    h = hub.data,
    task = useTask(),
    spinTask = useTask(),
    [game, set] = useState<Game>(),
    [spinResult, setSpinResult] = useState<SpinThaliResponse>(),
    now = useClock();

  async function doSpin() {
    let outcome: SpinThaliResponse | undefined;
    await spinTask.run(async () => {
      outcome = await api("spin", undefined);
      setSpinResult(outcome);
      await refresh();
      hub.retry();
    });
    return outcome;
  }

  return (
    <>
      <h1>{t("Play & earn")}</h1>
      {game ? (
        <Play
          game={game}
          exit={() => {
            set(undefined);
            hub.retry();
          }}
        />
      ) : (
        <>
          {hub.busy && !h ? (
            <SkeletonCards variant="games" count={3} />
          ) : (
            <State {...hub} />
          )}
          {h && (
            <>
              <div className="card streak">
                <h2 className="row">
                  <Flame
                    color="var(--primary)"
                    className={
                      h.streaks.current_activity_streak > 0
                        ? "flamePulse"
                        : undefined
                    }
                  />
                  {t("Streak")}{" "}
                  <CountUp value={h.streaks.current_activity_streak} />
                </h2>
                <p>
                  {t("Freezes")} {h.streaks.freezes_available}/2 ·{" "}
                  {t("Order streak")} {h.streaks.current_order_streak}
                </p>
                <b>
                  <CountUp value={h.earned_today} />/{h.daily_cap} {t("Coins")}
                </b>
                <progress
                  aria-label={t("Coins")}
                  max={h.daily_cap || 1}
                  value={h.earned_today}
                />
                <small>
                  {t("Midnight reset")} · IST{" "}
                  {countdown(day(1, now) + "T00:00:00+05:30", now)}
                </small>
              </div>
              <SpinWheel
                onSpin={doSpin}
                busy={spinTask.busy}
                result={spinResult}
                alreadySpun={Boolean(h.spin_played_today)}
                practiceOnly={
                  !h.kill_switches.earning_enabled ||
                  h.earned_today >= h.daily_cap
                }
                streakCount={h.streaks.current_activity_streak}
              />
              <State {...spinTask} />
              {!h.kill_switches.earning_enabled && (
                <p className="notice">
                  {t("ERR_KILL_SWITCH_ACTIVE")} · {t("practice")}
                </p>
              )}
              <State {...task} />
              {!h.games.length && <Empty />}
              {h.games.map((x) => (
                <button
                  key={x.game_type}
                  className="soft between game"
                  disabled={task.busy}
                  onClick={() =>
                    task.run(async () =>
                      set(await api("start", { game_type: x.game_type })),
                    )
                  }
                >
                  {x.game_type === "food_trivia" ? (
                    <BookOpen />
                  ) : x.game_type === "memory_match" ? (
                    <LayoutGrid />
                  ) : (
                    <Utensils />
                  )}
                  {t(x.game_type)}
                  <small>
                    {x.played_today ||
                    !h.kill_switches.earning_enabled ||
                    h.earned_today >= h.daily_cap
                      ? t("practice")
                      : t("Up to") + " " + x.max_coins}
                  </small>
                </button>
              ))}
            </>
          )}
        </>
      )}
    </>
  );
}
