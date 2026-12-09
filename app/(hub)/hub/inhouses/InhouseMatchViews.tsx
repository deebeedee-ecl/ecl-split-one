import Image from "next/image";
import Link from "next/link";
import { inhouseMatchHref } from "@/lib/inhouse-match-route";
import type { InhouseMatchSummary, LiveMatchData } from "@/lib/inhouse-match-dto";

const championIcons: Record<string, string> = {
  Aatrox: "/lol/champions/266.png",
  Ahri: "/lol/champions/103.png",
  Annie: "/lol/champions/1.png",
  Aphelios: "/lol/champions/523.png",
  Azir: "/lol/champions/268.png",
  Blitzcrank: "/lol/champions/53.png",
  Braum: "/lol/champions/201.png",
  Brand: "/lol/champions/63.png",
  "Cho'Gath": "/lol/champions/31.png",
  "Kai'Sa": "/lol/champions/145.png",
  "K'Sante": "/lol/champions/897.png",
  Caitlyn: "/lol/champions/51.png",
  Darius: "/lol/champions/122.png",
  Draven: "/lol/champions/119.png",
  Elise: "/lol/champions/60.png",
  Fiora: "/lol/champions/114.png",
  Galio: "/lol/champions/3.png",
  Gragas: "/lol/champions/79.png",
  Jax: "/lol/champions/24.png",
  Kennen: "/lol/champions/85.png",
  Kayn: "/lol/champions/141.png",
  Karma: "/lol/champions/43.png",
  LeeSin: "/lol/champions/64.png",
  "Lee Sin": "/lol/champions/64.png",
  Leona: "/lol/champions/89.png",
  Lucian: "/lol/champions/236.png",
  Lulu: "/lol/champions/117.png",
  Malphite: "/lol/champions/54.png",
  Maokai: "/lol/champions/57.png",
  MasterYi: "/lol/champions/11.png",
  "Master Yi": "/lol/champions/11.png",
  Mel: "/lol/champions/800.png",
  Milio: "/lol/champions/902.png",
  Morgana: "/lol/champions/25.png",
  Naafiri: "/lol/champions/950.png",
  Nasus: "/lol/champions/75.png",
  Nautilus: "/lol/champions/111.png",
  Neeko: "/lol/champions/518.png",
  Ornn: "/lol/champions/516.png",
  Orianna: "/lol/champions/61.png",
  Rakan: "/lol/champions/497.png",
  Rell: "/lol/champions/526.png",
  Renekton: "/lol/champions/58.png",
  Seraphine: "/lol/champions/147.png",
  Sett: "/lol/champions/875.png",
  Samira: "/lol/champions/360.png",
  Shaco: "/lol/champions/35.png",
  Sion: "/lol/champions/14.png",
  Swain: "/lol/champions/50.png",
  Sylas: "/lol/champions/517.png",
  Syndra: "/lol/champions/134.png",
  Taliyah: "/lol/champions/163.png",
  Thresh: "/lol/champions/412.png",
  Trundle: "/lol/champions/48.png",
  Varus: "/lol/champions/110.png",
  Vi: "/lol/champions/254.png",
  Viego: "/lol/champions/234.png",
  Viktor: "/lol/champions/112.png",
  Vladimir: "/lol/champions/8.png",
  Xayah: "/lol/champions/498.png",
  Yone: "/lol/champions/777.png",
  XinZhao: "/lol/champions/5.png",
  "Xin Zhao": "/lol/champions/5.png",
  Yuumi: "/lol/champions/350.png",
  Zed: "/lol/champions/238.png",
  Zeri: "/lol/champions/221.png",
  Gwen: "/lol/champions/887.png",
  Jarvan: "/lol/champions/59.png",
  Jinx: "/lol/champions/222.png",
  Ezreal: "/lol/champions/81.png",
};

const objectiveIcons: Record<string, string> = {
  Barons: "/lol/objectives/baron.png",
  Drakes: "/lol/objectives/dragon.png",
  Elders: "/lol/objectives/elder.png",
  Heralds: "/lol/objectives/herald.png",
  Towers: "/lol/objectives/tower.png",
  "Void Grubs": "/lol/objectives/void-grub.png",
};

const dragonIcons: Record<string, string> = {
  Cloud: "/lol/objectives/dragon-air.png",
  Infernal: "/lol/objectives/dragon-fire.png",
  Mountain: "/lol/objectives/dragon-earth.png",
  Ocean: "/lol/objectives/dragon-water.png",
  Hextech: "/lol/objectives/dragon.png",
};

const statLabels = [
  ["KDA", "kda"],
  ["Gold", "gold"],
  ["Towers", "towers"],
  ["Inhibs", "grubs"],
  ["Drakes", "drakes"],
  ["Elders", "elders"],
  ["Barons", "barons"],
] as const;

export function InhouseArchiveView({
  liveMatches,
  nextCursor = null,
  isFirstPage = true,
}: {
  liveMatches: InhouseMatchSummary[];
  nextCursor?: string | null;
  isFirstPage?: boolean;
}) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-5">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.16em] text-[#ff1728]">
            Stored Inhouses
          </p>
          <h2 className="mt-2 text-3xl font-black uppercase text-white">
            Recent Match Archive
          </h2>
        </div>
        <Link
          href="/hub/inhouses"
          className="border border-white/[0.10] bg-[#15161a] px-4 py-2 text-xs font-black uppercase tracking-[0.12em] text-white transition hover:bg-white/[0.06]"
        >
          Back to latest 5
        </Link>
      </div>

      <section
        aria-label="Full inhouse match archive"
        tabIndex={0}
        className="overflow-x-auto rounded-[1.4rem] border border-white/[0.08] bg-[#101420] shadow-[0_24px_90px_rgba(0,0,0,0.34)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#48f0df]"
      >
        <div className="grid min-w-[58rem] grid-cols-[7rem_minmax(14rem,1fr)_8rem_7rem_8rem_7rem] border-b border-white/[0.08] px-5 py-4 text-xs font-black uppercase tracking-[0.14em] text-[#8f97c5]">
          <span>ID</span>
          <span>Match</span>
          <span>Score</span>
          <span>Date</span>
          <span>Duration</span>
          <span />
        </div>
        {liveMatches.length === 0 ? (
          <div className="min-w-[58rem] px-5 py-12 text-center">
            <p className="text-lg font-black text-white">No archived inhouse matches yet</p>
            <p className="mt-2 text-sm font-semibold text-[#8f97c5]">
              Completed ranked inhouses will appear here after their results are accepted.
            </p>
          </div>
        ) : liveMatches.map((match) => (
          <Link
            key={match.routeId}
            href={inhouseMatchHref(match)}
            className="grid min-w-[58rem] grid-cols-[7rem_minmax(14rem,1fr)_8rem_7rem_8rem_7rem] items-center border-b border-white/[0.06] px-5 py-4 text-sm font-bold text-white transition last:border-b-0 hover:bg-white/[0.04]"
          >
            <span className="font-black text-[#48f0df]">{match.id}</span>
            <span className="min-w-0">
              <span className="block truncate font-black">
                {match.blue} vs {match.red}
              </span>
              <span className="mt-1 block text-xs font-semibold text-[#8f97c5]">
                {match.stage} | {match.game}
              </span>
            </span>
            <span className="text-lg font-black">{match.score}</span>
            <span className="text-[#c9cee9]">{match.date}</span>
            <span className="text-[#c9cee9]">{match.duration}</span>
            <span className="text-right text-xs font-black uppercase tracking-[0.12em] text-[#ff7088]">
              View
            </span>
          </Link>
        ))}
      </section>

      <nav aria-label="Inhouse archive pagination" className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#8f97c5]">
          Showing {liveMatches.length} accepted {liveMatches.length === 1 ? "match" : "matches"}
        </p>
        <div className="flex items-center gap-3">
          {!isFirstPage && (
            <Link
              href="/hub/inhouses/archive"
              className="border border-white/[0.10] bg-[#15161a] px-4 py-2 text-xs font-black uppercase tracking-[0.12em] text-white transition hover:bg-white/[0.06]"
            >
              Newest
            </Link>
          )}
          {nextCursor && (
            <Link
              href={`/hub/inhouses/archive?after=${encodeURIComponent(nextCursor)}`}
              className="border border-[#48f0df]/35 bg-[#48f0df]/10 px-4 py-2 text-xs font-black uppercase tracking-[0.12em] text-[#48f0df] transition hover:bg-[#48f0df]/15"
            >
              Older matches
            </Link>
          )}
        </div>
      </nav>
    </div>
  );
}
export function InhouseMatchDetailView({ match }: { match: LiveMatchData }) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-5">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.16em] text-[#ff1728]">
            {match.id}
          </p>
          <h2 className="mt-2 text-3xl font-black uppercase text-white">
            {match.blue} vs {match.red}
          </h2>
        </div>
        <Link
          href="/hub/inhouses/archive"
          className="border border-white/[0.10] bg-[#15161a] px-4 py-2 text-xs font-black uppercase tracking-[0.12em] text-white transition hover:bg-white/[0.06]"
        >
          Back to archive
        </Link>
      </div>
      <InhouseMatchReport match={match} />
    </div>
  );
}
export function InhouseMatchReport({ match }: { match: LiveMatchData }) {
  return (
    <section className="relative overflow-hidden rounded-[1.4rem] border border-[#7f6bff]/35 bg-[#0c0620] p-4 shadow-[0_24px_90px_rgba(0,0,0,0.42)] sm:p-5">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_12%_8%,rgba(104,96,255,0.42),transparent_25%),radial-gradient(circle_at_88%_10%,rgba(255,93,128,0.3),transparent_30%),linear-gradient(135deg,rgba(60,30,140,0.68),rgba(8,4,26,0.98)_46%,rgba(18,4,31,0.98))]" />
      <div className="relative">
        <ScoreStrip match={match} />

        <div className="mt-5 grid gap-6 2xl:grid-cols-[minmax(20rem,42%)_minmax(0,58%)]">
          <GameStats match={match} />

          <div className="space-y-6">
            <DamagePanel match={match} />
            <MatchStandouts match={match} />
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm font-black uppercase tracking-[0.14em] text-[#c9cee9]">
          <span>ECL Ranked Inhouses</span>
          <span>
            {match.stage} | {match.game}
          </span>
          <span>{match.date}</span>
        </div>
      </div>
    </section>
  );
}

function ScoreStrip({ match }: { match: LiveMatchData }) {
  const [blueScore, redScore] = match.score.split(" - ");

  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] grid-rows-[auto_auto_auto] items-stretch overflow-hidden rounded-sm text-white shadow-[0_18px_54px_rgba(36,30,120,0.24)] md:grid-cols-[minmax(7rem,1fr)_3rem_4.25rem_5.5rem_4.25rem_3rem_minmax(7rem,1fr)] md:grid-rows-1 lg:grid-cols-[minmax(9rem,1fr)_4rem_5rem_7rem_5rem_4rem_minmax(9rem,1fr)] 2xl:grid-cols-[1fr_5rem_6rem_8rem_6rem_5rem_1fr]"
      style={{
        background:
          "linear-gradient(90deg, rgba(42, 85, 255, 0.95) 0%, rgba(35, 59, 180, 0.78) 20%, rgba(13, 11, 31, 0.98) 43%, rgba(13, 11, 31, 0.98) 57%, rgba(126, 18, 47, 0.78) 80%, rgba(255, 30, 48, 0.95) 100%)",
      }}
    >
      <div className="col-start-1 row-start-1 min-w-0 truncate px-1 py-3 text-xs font-black uppercase tracking-normal sm:px-3 sm:text-xl md:col-auto md:row-auto md:py-4 md:text-2xl lg:px-5 lg:text-3xl 2xl:px-6 2xl:py-5 2xl:text-4xl" title={match.blue}>
        {match.blue}
      </div>
      <div className="col-start-1 row-start-2 border-t border-white/[0.16] py-2 text-center text-3xl font-black text-[#7c8cff] md:col-auto md:row-auto md:border-l md:border-t-0 md:py-4 lg:text-4xl 2xl:py-5 2xl:text-5xl">
        {blueScore}
      </div>
      <div className="col-start-1 row-start-3 border-t border-white/[0.16] py-2 text-center text-xs font-light uppercase text-white/74 md:col-auto md:row-auto md:border-x md:border-t-0 md:py-4 md:text-sm lg:text-xl 2xl:py-5 2xl:text-2xl">
        {match.blueResult}
      </div>
      <div className="col-start-2 row-span-3 row-start-1 flex flex-col justify-center border-x border-white/[0.16] py-3 text-center md:col-auto md:row-auto md:block md:border-x-0 2xl:py-4">
        <p className="text-[0.6rem] font-black uppercase tracking-[0.14em] text-white/65 sm:text-xs">
          Game Time
        </p>
        <p className="text-xl font-light tracking-normal sm:text-2xl lg:text-3xl 2xl:text-4xl">{match.duration}</p>
      </div>
      <div className="col-start-3 row-start-3 border-t border-white/[0.16] py-2 text-center text-xs font-light uppercase text-white/74 md:col-auto md:row-auto md:border-x md:border-t-0 md:py-4 md:text-sm lg:text-xl 2xl:py-5 2xl:text-2xl">
        {match.redResult}
      </div>
      <div className="col-start-3 row-start-2 border-t border-white/[0.16] py-2 text-center text-3xl font-black text-[#ff3048] md:col-auto md:row-auto md:border-t-0 md:py-4 lg:text-4xl 2xl:py-5 2xl:text-5xl">
        {redScore}
      </div>
      <div className="col-start-3 row-start-1 min-w-0 truncate px-1 py-3 text-right text-xs font-black uppercase tracking-normal sm:px-3 sm:text-xl md:col-auto md:row-auto md:py-4 md:text-2xl lg:px-5 lg:text-3xl 2xl:px-6 2xl:py-5 2xl:text-4xl" title={match.red}>
        {match.red}
      </div>
    </div>
  );
}

function GameStats({ match }: { match: LiveMatchData }) {
  return (
    <section className="rounded-sm bg-[#11072b]/80 p-4 sm:p-6">
      <h2 className="text-center text-xl font-black uppercase tracking-[0.14em] text-white">
        Game Stats
      </h2>
      <div className="mt-5 border-t border-white/16">
        {statLabels.map(([label, key]) => {
          const value = match.stats[key];
          const drakeCounts =
            key === "drakes" &&
            Array.isArray(value) &&
            value.length === 2 &&
            value.every((item) => /^\d+$/.test(String(item)));
          const blue = Array.isArray(value) && key === "drakes" && !drakeCounts ? value.slice(0, 2).join(" / ") : value[0];
          const red = Array.isArray(value) && key === "drakes" && !drakeCounts ? value.slice(2).join(" / ") : value[1];

          return (
            <div
              key={label}
              className="grid grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)] items-center border-b border-white/16 py-4 text-center sm:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1fr)]"
            >
              <span className="text-lg font-light text-white sm:text-2xl">
                {key === "drakes" && !drakeCounts ? <DragonList value={blue} /> : blue}
              </span>
              <span className="text-[0.65rem] font-black uppercase tracking-[0.06em] text-white/75 sm:text-sm sm:tracking-[0.08em]">
                <StatLabel label={label} />
              </span>
              <span className="text-lg font-light text-white sm:text-2xl">
                {key === "drakes" && !drakeCounts ? <DragonList value={red} /> : red}
              </span>
            </div>
          );
        })}
        <div
          className="grid grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)] items-center border-b border-white/16 py-4 sm:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1fr)]"
        >
          <DraftIcons champions={match.blueDraft} tone="blue" />
          <span className="text-center text-[0.65rem] font-black uppercase tracking-[0.06em] text-white/75 sm:text-sm sm:tracking-[0.08em]">
            Bans
          </span>
          <DraftIcons champions={match.redDraft} tone="red" />
        </div>
      </div>
    </section>
  );
}

function DraftIcons({ champions, tone }: { champions: string[]; tone: "blue" | "red" }) {
  return (
    <div className={`flex min-w-0 flex-wrap gap-2 ${tone === "red" ? "justify-end" : ""}`}>
      {champions.map((champion) => (
        <ChampionIcon
          key={champion}
          champion={champion}
          className={`h-9 w-9 rounded-sm ring-1 ${
            tone === "blue" ? "ring-[#8b7cff]/70" : "ring-[#ff7088]/70"
          }`}
        />
      ))}
    </div>
  );
}

function DamagePanel({ match }: { match: LiveMatchData }) {
  const maxDamage = Math.max(
    ...match.blueDamage.map((item) => Number(item[2])),
    ...match.redDamage.map((item) => Number(item[2])),
  );

  return (
    <section className="rounded-sm bg-[#09031a]/80 p-4 sm:p-6">
      <h2 className="text-center text-xl font-black uppercase tracking-[0.14em] text-white">
        Damage &amp; LP
      </h2>
      <div className="mt-5 space-y-4">
        {match.blueDamage.map((bluePlayer, index) => {
          const redPlayer = match.redDamage[index];

          return (
            <div
              key={String(bluePlayer[0])}
              className="grid items-center gap-5 2xl:grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)]"
            >
              <DamageBar player={bluePlayer} max={maxDamage} tone="blue" />
              <span className="hidden h-px bg-white/10 2xl:block" />
              {redPlayer ? (
                <DamageBar player={redPlayer} max={maxDamage} tone="red" align="right" />
              ) : (
                <span />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function DamageBar({
  player,
  max,
  tone,
  align = "left",
}: {
  player: LiveMatchData["blueDamage"][number];
  max: number;
  tone: "blue" | "red";
  align?: "left" | "right";
}) {
  const [playerName, champion, , kda, role, , lpChange, eloBefore, eloAfter] = player as unknown as readonly [
    string,
    string,
    number,
    string | undefined,
    string | undefined,
    string | undefined,
    number | null | undefined,
    number | null | undefined,
    number | null | undefined,
  ];
  const width = (Number(player[2]) / max) * 100;
  const kdaColor = tone === "blue" ? "text-[#83a8ff]" : "text-[#ff7b8a]";
  const roleLabel = formatRole(role);

  return (
    <div className={`min-w-0 ${align === "right" ? "text-right" : "text-left"}`}>
      <div className={`flex min-w-0 items-center gap-3 ${align === "right" ? "justify-end" : ""}`}>
        {align === "left" && <ChampionIcon champion={champion} className="h-12 w-12 rounded-sm" />}
        <p className="min-w-0 text-base font-black leading-5 text-white sm:text-lg">
          <span className="block truncate" title={stripRiotTag(playerName)}>
            {stripRiotTag(playerName)}
          </span>
          <span className="block truncate text-white/80">
            {kda && <span className={kdaColor}>{kda}</span>}
            {roleLabel && (
              <span className="ml-2 text-xs font-black uppercase tracking-[0.08em] text-white/45">
                {roleLabel}
              </span>
            )}
          </span>
          {lpChange === null ? (
            <span className="mt-1 block text-[10px] font-black uppercase tracking-[0.08em] text-white/35">Unrated</span>
          ) : typeof lpChange === "number" ? (
            <span className="mt-1 block text-[10px] font-black tracking-[0.04em]">
              <span className={lpChange >= 0 ? "text-[#48f0df]" : "text-[#ff7b8a]"}>
                {lpChange >= 0 ? "+" : ""}{lpChange} LP
              </span>
              {typeof eloBefore === "number" && typeof eloAfter === "number" && (
                <span className="ml-2 text-white/45">{eloBefore} → {eloAfter}</span>
              )}
            </span>
          ) : null}
        </p>
        {align === "right" && <ChampionIcon champion={champion} className="h-12 w-12 rounded-sm" />}
      </div>
      <div className="mt-2 h-3 w-full">
        <span
          className="block h-full min-w-8"
          style={{
            backgroundColor: tone === "blue" ? "#246bff" : "#ff2338",
            marginLeft: align === "right" ? "auto" : undefined,
            width: `${Math.max(width, 12)}%`,
          }}
        />
      </div>
    </div>
  );
}

function MatchStandouts({ match }: { match: LiveMatchData }) {
  const standouts = getStandouts(match);

  return (
    <section className="rounded-sm bg-[linear-gradient(135deg,rgba(26,34,80,0.72),rgba(7,5,18,0.94)_48%,rgba(78,12,28,0.62))] p-4 sm:p-6">
      <h2 className="text-center text-xl font-black uppercase tracking-[0.14em] text-white">
        Match Standouts
      </h2>
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <StandoutCard label="MVP" player={standouts.mvp} tone="gold" />
        <StandoutCard label="SVP" player={standouts.svp} tone="silver" />
      </div>
    </section>
  );
}

function StandoutCard({
  label,
  player,
  tone,
}: {
  label: "MVP" | "SVP";
  player: readonly [string, string, string, string?];
  tone: "gold" | "silver";
}) {
  const accent = tone === "gold" ? "#ffd84d" : "#d7dde8";
  const soft = tone === "gold" ? "rgba(255,216,77,0.18)" : "rgba(215,221,232,0.15)";
  const border = tone === "gold" ? "rgba(255,216,77,0.28)" : "rgba(215,221,232,0.24)";

  return (
    <div
      className="rounded-sm border p-5"
      style={{ borderColor: border, background: `linear-gradient(135deg, ${soft}, rgba(7,8,14,0.76))` }}
    >
      <div className="flex items-center gap-4">
        <ChampionIcon champion={player[1]} className="h-16 w-16 rounded-sm" />
        <div className="min-w-0">
          <p
            className="text-xs font-black uppercase tracking-[0.18em]"
            style={{ color: accent }}
          >
            {label}
          </p>
          <p className="mt-1 truncate text-2xl font-black text-white">
            {stripRiotTag(player[0])}
          </p>
        </div>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[0.68rem] font-black uppercase tracking-[0.14em] text-white/45">
            Champion
          </p>
          <p className="mt-1 text-lg font-black text-white">{player[3] ?? player[1]}</p>
        </div>
        <div>
          <p className="text-[0.68rem] font-black uppercase tracking-[0.14em] text-white/45">
            KDA
          </p>
          <p className="mt-1 text-lg font-black" style={{ color: accent }}>
            {player[2]}
          </p>
        </div>
      </div>
    </div>
  );
}

function getStandouts(match: LiveMatchData) {
  const explicitStandouts = (match as unknown as {
    standouts?: {
      mvp: readonly [string, string, string, string?];
      svp: readonly [string, string, string, string?];
    };
  }).standouts;

  if (explicitStandouts) {
    return explicitStandouts;
  }

  const winnerDamage = match.blueResult === "WIN" ? match.blueDamage : match.redDamage;
  const loserDamage = match.blueResult === "WIN" ? match.redDamage : match.blueDamage;

  return {
    mvp: damagePlayerToStandout(findTopDamage(winnerDamage)),
    svp: damagePlayerToStandout(findTopDamage(loserDamage)),
  };
}

function findTopDamage(players: LiveMatchData["blueDamage"]) {
  return players.reduce((best, player) => (Number(player[2]) > Number(best[2]) ? player : best));
}

function damagePlayerToStandout(player: LiveMatchData["blueDamage"][number]) {
  const [name, champion, , kda, , championName] = player as unknown as readonly [
    string,
    string,
    number,
    string | undefined,
    string | undefined,
    string | undefined,
  ];

  return [name, champion, kda ?? "-", championName] as const;
}

function formatRole(position?: string) {
  const role = position?.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (role === "TOP" || role === "TOP_LANE") return "TOP";
  if (role === "JUNGLE" || role === "JGL") return "JNG";
  if (role === "MID" || role === "MIDDLE" || role === "MID_LANE") return "MID";
  if (role === "ADC" || role === "BOT" || role === "BOTTOM" || role === "BOTTOM_LANE") return "ADC";
  if (role === "SUP" || role === "SUPPORT" || role === "UTILITY") return "SUP";
  return "";
}

function StatLabel({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center justify-center">
      {label}
    </span>
  );
}

function stripRiotTag(name: string) {
  return name.split("#")[0] ?? name;
}

function DragonList({ value }: { value: string }) {
  if (!value || value === "-") return <span>-</span>;

  return (
    <span className="inline-flex items-center justify-center gap-1">
      {value.split(" / ").map((dragon, index) => {
        const icon = dragonIcons[dragon] ?? objectiveIcons.Drakes;

        return (
          <Image
            key={`${dragon}-${index}`}
            src={icon}
            alt={dragon}
            width={24}
            height={24}
            title={dragon}
            className="h-6 w-6 object-contain"
          />
        );
      })}
    </span>
  );
}

function ChampionIcon({
  champion,
  className,
}: {
  champion: string;
  className: string;
}) {
  if (champion === "No Ban") {
    return (
      <span
        title="No ban"
        className={`flex items-center justify-center bg-[#050608] ${className}`}
      >
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="h-[72%] w-[72%]"
        >
          <path
            d="M32 8 48 18 52 39 41 34 34 51 30 51 23 34 12 39 16 18 32 8Z"
            fill="#6d7a80"
          />
          <path
            d="M22 26c5 1 8 4 10 10 2-6 5-9 10-10-3 9-7 14-10 17-3-3-7-8-10-17Z"
            fill="#050608"
          />
          <path
            d="M32 8 48 18 52 39 41 34 34 51 30 51 23 34 12 39 16 18 32 8Z"
            fill="none"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="2"
          />
        </svg>
      </span>
    );
  }

  // Support numeric champion IDs (e.g. "238" for Zed) as returned by lzyumi
  const icon = championIcons[champion] ?? (/^\d+$/.test(champion) ? `/lol/champions/${champion}.png` : null);

  if (!icon) {
    return (
      <span className={`flex items-center justify-center bg-white/10 text-[0.62rem] font-black text-white ${className}`}>
        {champion.slice(0, 2).toUpperCase()}
      </span>
    );
  }

  return (
    <Image
      src={icon}
      alt={champion}
      width={64}
      height={64}
      title={champion}
      className={`object-cover ${className}`}
    />
  );
}
