import { Anchor, Badge, Button, Card, Checkbox, Code, Group, Stack, Table, Text, Tooltip } from "@mantine/core";
import { memo } from "react";
import { useDialogs } from "./dialogs";
import { useJobs } from "./jobs";
import { enabled, useConfig } from "./config";
import { useNarrow } from "./useNarrow";
import { age, canTrain, isRunError, isRunStale, labelColor, reviewColor, runColor, verdictColor } from "./status";
import { commandFor, type ActionBody, type PrRow, type RepoConfig } from "./types";

const hasVerdict = (cfg: RepoConfig): boolean => Boolean(cfg.commands.verdict ?? cfg.commands.train_verdict);

interface Props {
  prs: PrRow[];
  picked: number[];
  onPick: (n: number, on: boolean) => void;
}

export function PrTable({ prs, picked, onPick }: Props) {
  const cfg = useConfig();
  const narrow = useNarrow();
  const showVerdict = hasVerdict(cfg);
  if (narrow) return <PrCards prs={prs} picked={picked} onPick={onPick} />;
  return (
    <Table.ScrollContainer minWidth={1100}>
      <Table striped highlightOnHover verticalSpacing="xs" data-testid="pr-table">
        <Table.Thead>
          <Table.Tr>
            <Table.Th />
            <Table.Th>#</Table.Th>
            <Table.Th>Title</Table.Th>
            <Table.Th>Branch / scope</Table.Th>
            <Table.Th>Author</Table.Th>
            <Table.Th>Head</Table.Th>
            <Table.Th>Age</Table.Th>
            <Table.Th>Labels</Table.Th>
            <Table.Th>Review</Table.Th>
            {showVerdict && <Table.Th>Verdict</Table.Th>}
            <Table.Th>Actions</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {prs.length === 0 && (
            <Table.Tr>
              <Table.Td colSpan={showVerdict ? 11 : 10}>
                <Text c="dimmed">No open pull requests (yet).</Text>
              </Table.Td>
            </Table.Tr>
          )}
          {prs.map((p) => (
            <PrRowView key={p.number} p={p} picked={picked.includes(p.number)} onPick={onPick} />
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

const PrRowView = memo(function PrRowView({ p, picked, onPick }: { p: PrRow; picked: boolean; onPick: Props["onPick"] }) {
  const cfg = useConfig();
  const v = p.status;
  const rv = p.review;
  return (
    <Table.Tr data-testid={`pr-${p.number}`}>
      <Table.Td>
        {canTrain(cfg, p) && (
          <Checkbox
            checked={picked}
            onChange={(e) => onPick(p.number, e.currentTarget.checked)}
            aria-label={`Add #${p.number} to the train`}
            data-testid={`pick-${p.number}`}
          />
        )}
      </Table.Td>
      <Table.Td>{p.number}</Table.Td>
      <Table.Td>
        <Tooltip label={<Text size="xs" className="pr-summary">{p.summary || "no summary"}</Text>} multiline maw={560} openDelay={300} withinPortal>
          <Text size="sm" span data-testid={`title-${p.number}`}>{p.title}</Text>
        </Tooltip>{" "}
        <Anchor size="xs" href={`${p.url}/files`} target="_blank" rel="noreferrer" data-testid={`diff-${p.number}`}>
          diff ↗
        </Anchor>
        <Text size="sm" span>
          {" "}
          {p.draft && (
            <Badge size="xs" color="gray" variant="outline">
              draft
            </Badge>
          )}
        </Text>
        <PrDetails p={p} />
      </Table.Td>
      <Table.Td className="nowrap">
        <Code>{p.branch}</Code>
        <Text size="xs" c="dimmed">
          {p.scope}
        </Text>
      </Table.Td>
      <Table.Td>{p.author}</Table.Td>
      <Table.Td>
        <Code>{p.head.slice(0, 7)}</Code>
      </Table.Td>
      <Table.Td>{age(p.created_at)}</Table.Td>
      <Table.Td className="nowrap">
        <Group gap={4}>
          {p.labels.map((l) => {
            const c = labelColor(cfg, l);
            return (
              <Badge key={l} size="sm" variant={c === "gray" ? "outline" : "light"} color={c}>
                {l}
              </Badge>
            );
          })}
        </Group>
      </Table.Td>
      <Table.Td className="nowrap">
        <Badge size="sm" variant="light" color={reviewColor(rv.state)}>
          {rv.state}
        </Badge>
        {rv.state !== "NONE" &&
          (rv.answered ? (
            <Text size="xs" c="green">
              answered
            </Text>
          ) : (
            <Text size="xs" c="red" fw={700}>
              unanswered
            </Text>
          ))}
        <Text size="xs" c="dimmed">
          {rv.author}
        </Text>
      </Table.Td>
      {hasVerdict(cfg) && (
        <Table.Td className="nowrap">
          <Tooltip label={v?.line || "no verdict line"} multiline maw={500} openDelay={300}>
            <Badge color={verdictColor(cfg, v?.verdict)} variant="filled" data-testid={`verdict-${p.number}`}>
              {v?.verdict ?? "…"}
            </Badge>
          </Tooltip>
          {v && v.reasons.length > 0 && (
            <Text size="xs" c="dimmed" className="wrap">
              {v.reasons.join("; ")}
            </Text>
          )}
        </Table.Td>
      )}
      <Table.Td>
        <Actions p={p} />
      </Table.Td>
    </Table.Tr>
  );
});

function Actions({ p }: { p: PrRow }) {
  const { confirm, prompt } = useDialogs();
  const { run } = useJobs();
  const cfg = useConfig();
  const n = p.number;
  const toggleLabels = [
    cfg.conventions.ready_for_train_label,
    cfg.conventions.not_ready_label,
    cfg.conventions.maintainer_label,
  ].filter((x): x is string => Boolean(x));

  const ask = async (b: ActionBody, title: string, message: string, confirmLabel: string, danger = true) => {
    if (await confirm({ title, message, command: commandFor(cfg, b), confirmLabel, danger })) void run(b);
  };

  const close = async () => {
    const comment = await prompt({
      title: `Close #${n}`,
      message: p.title,
      label: "Comment (optional)",
      command: (c) => commandFor(cfg, { kind: "close", pr: n, comment: c }),
      confirmLabel: "Close PR",
      danger: true,
    });
    if (comment !== null) void run({ kind: "close", pr: n, comment });
  };

  return (
    <Group gap={4} wrap="wrap">
      {p.is_train && (
        <>
          {enabled(cfg, "reverify") && (
            <Button
              size="compact-xs"
              variant="light"
              data-testid={`reverify-${n}`}
              onClick={() =>
                void ask(
                  { kind: "reverify", pr: n },
                  `Reverify train #${n}`,
                  "Merges main and updated constituent branches into the train, pushes, and starts a verify run.",
                  "Reverify",
                  false,
                )
              }
            >
              reverify
            </Button>
          )}
          {enabled(cfg, "reverify_cancel") && (
            <Button
              size="compact-xs"
              variant="light"
              color="orange"
              data-testid={`reverify_cancel-${n}`}
              onClick={() =>
                void ask({ kind: "reverify_cancel", pr: n }, `Cancel and reverify #${n}`, "Cancels the stale verify run of this train and reverifies it.", "Cancel + reverify")
              }
            >
              cancel+reverify
            </Button>
          )}
        </>
      )}
      <Button
        size="compact-xs"
        variant="light"
        color="red"
        data-testid={`merge-${n}`}
        onClick={() =>
          void ask(
            { kind: "merge", pr: n },
            p.is_train ? `MERGE train #${n}` : `MERGE #${n}`,
            p.is_train ? "Merges this train into main with a merge commit." : `Merges #${n} (${p.title}) into ${p.base} with a merge commit.`,
            "Merge",
          )
        }
      >
        merge
      </Button>
      {enabled(cfg, "label") &&
        toggleLabels.map((lbl) => {
          const has = p.labels.includes(lbl);
          const testId = lbl === cfg.conventions.maintainer_label ? `label-${n}` : `label-${n}-${lbl}`;
          return (
            <Button
              key={lbl}
              size="compact-xs"
              variant="light"
              color={labelColor(cfg, lbl)}
              data-testid={testId}
              onClick={() =>
                void ask(
                  { kind: "label", pr: n, add: !has, label: lbl },
                  `${has ? "Remove" : "Add"} label ${lbl} on #${n}`,
                  p.title,
                  has ? "Remove label" : "Add label",
                  false,
                )
              }
            >
              {has ? `− ${lbl}` : `+ ${lbl}`}
            </Button>
          );
        })}
      <Button size="compact-xs" variant="light" color="red" data-testid={`close-${n}`} onClick={() => void close()}>
        close
      </Button>
    </Group>
  );
}

function PrDetails({ p }: { p: PrRow }) {
  const cfg = useConfig();
  const showVerify = Boolean(cfg.conventions.verify_workflow) || p.verify_run !== null;
  if (!p.is_train && !showVerify) return null;
  const stale = p.verify_run !== null && !isRunError(p.verify_run) && isRunStale(p.verify_run, p.head);
  return (
    <Stack gap={2} mt={4}>
      {p.is_train && (
        <Text size="xs" c="dimmed">
          constituents: {p.constituents.length ? p.constituents.map((c) => `#${c}`).join(", ") : "none found"}
        </Text>
      )}
      {showVerify && (
        <Group gap={4}>
          <Text size="xs" c="dimmed">
            verify:
          </Text>
          {p.verify_run === null ? (
            <Text size="xs" c="dimmed" data-testid={`verify-${p.number}`}>
              no run
            </Text>
          ) : isRunError(p.verify_run) ? (
            <Text size="xs" c="red" data-testid={`verify-${p.number}`}>
              {p.verify_run.error}
            </Text>
          ) : (
            <Tooltip
              label={`Run is for ${p.verify_run.headSha.slice(0, 7)}, PR head is ${p.head.slice(0, 7)}`}
              disabled={!stale}
              openDelay={300}
            >
              <Anchor href={p.verify_run.url} target="_blank" rel="noreferrer" size="xs">
                <Badge size="xs" color={runColor(p.verify_run, p.head)} variant="light" data-testid={`verify-${p.number}`}>
                  {p.verify_run.status}/{p.verify_run.conclusion || "-"}
                  {stale ? " (stale)" : ""}
                </Badge>
              </Anchor>
            </Tooltip>
          )}
        </Group>
      )}
    </Stack>
  );
}

/** Phone layout: one card per PR, with the same test ids as the table row. */
function PrCards({ prs, picked, onPick }: Props) {
  return (
    <Stack gap="sm" data-testid="pr-cards">
      {prs.length === 0 && <Text c="dimmed">No open pull requests (yet).</Text>}
      {prs.map((p) => (
        <PrCard key={p.number} p={p} picked={picked.includes(p.number)} onPick={onPick} />
      ))}
    </Stack>
  );
}

const PrCard = memo(function PrCard({ p, picked, onPick }: { p: PrRow; picked: boolean; onPick: Props["onPick"] }) {
  const cfg = useConfig();
  const v = p.status;
  const rv = p.review;
  return (
    <Card withBorder padding="sm" className="pr-card" data-testid={`pr-${p.number}`}>
      <Stack gap={6}>
        <Group gap="xs" wrap="nowrap" align="flex-start">
          {canTrain(cfg, p) && (
            <Checkbox
              checked={picked}
              onChange={(e) => onPick(p.number, e.currentTarget.checked)}
              aria-label={`Add #${p.number} to the train`}
              data-testid={`pick-${p.number}`}
            />
          )}
          <Text size="sm" className="pr-card-title">
            <b>#{p.number}</b>{" "}
            <span data-testid={`title-${p.number}`}>{p.title}</span>{" "}
            <Anchor size="xs" href={`${p.url}/files`} target="_blank" rel="noreferrer" data-testid={`diff-${p.number}`}>
              diff ↗
            </Anchor>{" "}
            {p.draft && (
              <Badge size="xs" color="gray" variant="outline">
                draft
              </Badge>
            )}
          </Text>
        </Group>
        <Group gap="xs">
          {hasVerdict(cfg) && (
            <Badge color={verdictColor(cfg, v?.verdict)} variant="filled" className="nowrap" data-testid={`verdict-${p.number}`}>
              {v?.verdict ?? "…"}
            </Badge>
          )}
          <Badge size="sm" variant="light" color={reviewColor(rv.state)}>
            review: {rv.state}
          </Badge>
          {rv.state !== "NONE" && (
            <Text size="xs" c={rv.answered ? "green" : "red"} fw={rv.answered ? undefined : 700}>
              {rv.answered ? "answered" : "unanswered"}
            </Text>
          )}
        </Group>
        {hasVerdict(cfg) && v && v.reasons.length > 0 && (
          <Text size="xs" c="dimmed">
            {v.reasons.join("; ")}
          </Text>
        )}
        <Group gap="xs">
          <Code className="pr-card-branch">{p.branch}</Code>
          {p.scope && (
            <Text size="xs" c="dimmed">
              {p.scope}
            </Text>
          )}
        </Group>
        <Text size="xs" c="dimmed">
          {p.author} · <Code>{p.head.slice(0, 7)}</Code> · {age(p.created_at)}
        </Text>
        {p.labels.length > 0 && (
          <Group gap={4}>
            {p.labels.map((l) => {
              const c = labelColor(cfg, l);
              return (
                <Badge key={l} size="sm" variant={c === "gray" ? "outline" : "light"} color={c}>
                  {l}
                </Badge>
              );
            })}
          </Group>
        )}
        <PrDetails p={p} />
        <Actions p={p} />
      </Stack>
    </Card>
  );
});
