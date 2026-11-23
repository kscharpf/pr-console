import type { PrRow, RepoConfig, VerifyRun, VerifyRunError } from "./types";

/** The colour of a label badge and its toggle button. */
export function labelColor(cfg: RepoConfig, label: string): string {
  if (label === cfg.conventions.ready_for_train_label) return "green";
  if (label === cfg.conventions.not_ready_label) return "red";
  if (label === cfg.conventions.maintainer_label) return "orange";
  return "gray";
}

/** The colour of a verdict: the config's [verdicts] strings, else UNKNOWN. */
export function verdictColor(cfg: RepoConfig, v: string | undefined): string {
  if (v === undefined) return "gray";
  if (v === cfg.verdicts.ready_for_train) return "green";
  if (v === cfg.verdicts.ready) return "teal";
  if (v === cfg.verdicts.not_ready) return "red";
  if (v === "UNKNOWN") return "orange";
  return "gray";
}

export function reviewColor(state: string): string {
  switch (state) {
    case "APPROVED":
      return "green";
    case "CHANGES_REQUESTED":
      return "red";
    case "COMMENTED":
      return "blue";
    case "DISMISSED":
      return "gray";
    default:
      return "gray";
  }
}

export function isRunError(r: VerifyRun | VerifyRunError): r is VerifyRunError {
  return "error" in r;
}

export function isRunStale(r: VerifyRun, head: string): boolean {
  return Boolean(r.headSha && head && r.headSha !== head);
}

export function runColor(r: VerifyRun, head?: string): string {
  if (head && isRunStale(r, head)) return "orange";
  if (r.status !== "completed") return "yellow";
  if (r.conclusion === "success") return "green";
  if (r.conclusion === "cancelled" || r.conclusion === "skipped") return "gray";
  return "red";
}

export function age(iso: string): string {
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  if (!Number.isFinite(h)) return "";
  return h < 48 ? `${Math.max(0, Math.round(h))}h` : `${Math.round(h / 24)}d`;
}

/** A PR can join a train when its ready_for_train_label (or verdict) matches and trains can be built. */
export const canTrain = (cfg: RepoConfig, p: PrRow): boolean => {
  if (!cfg.actions.includes("train")) return false;
  if (cfg.conventions.ready_for_train_label !== undefined) {
    return p.labels.includes(cfg.conventions.ready_for_train_label);
  }
  return cfg.verdicts.ready_for_train !== undefined && p.status?.verdict === cfg.verdicts.ready_for_train;
};

/** The worktree path, shortened below the config's worktrees directory. */
export function shortPath(cfg: RepoConfig, p: string): string {
  const dir = cfg.conventions.worktrees_dir;
  if (!dir) return p;
  const i = p.indexOf(`/${dir}/`);
  return i < 0 ? p : "…/" + p.slice(i + dir.length + 2);
}
