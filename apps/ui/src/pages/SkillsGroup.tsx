import { useState } from "react";
import {
  describeError,
  type SkillsView,
  type SkillUseView,
  type SkillView,
} from "../api/client.ts";
import { Button, ErrorBanner, Loading } from "../components/ui.tsx";
import { useClient } from "../store/context.tsx";

/**
 * skills-run (SK-6, ADR 0124): the Extensions panel's Skills group. A project's repository
 * skills are listed under the project ("From this project's repository, read 5 December
 * 14:02"), each with its switch, its "Used in" line in the daemon's words and a "Use in" editor
 * (the agents) that sends exactly the uses PUT /skills/:key/uses parses. A skill added from
 * elsewhere keeps its extension row (approval, switch, Remove) and gets the same "Used in" line
 * and editor (the projects and the agents) under it: `SkillUse`. W8j-win-skfindred: a project
 * whose repository is still being read when the daemon stopped waiting for it gets its heading
 * and the daemon's sentence ("...still being read...; this list updates when the read ends"),
 * never "No skills yet"; the list reloads on the `extension.changed` frame its read's end sends.
 * sk-carried-rest (W8j-wf-firstfail): a project whose repository could not be read, with nothing
 * kept, gets its heading and the daemon's sentence saying why ("This project's skills cannot be
 * read now: its repository could not be reached."), never "No skills yet".
 */
export function RepositorySkills({
  view,
  loading,
  error,
  onRetry,
  onChange,
  fetchedCount,
}: {
  view: SkillsView | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onChange: (next: SkillView) => void;
  /** The skills added from elsewhere listed under this part, for the empty sentence. */
  fetchedCount: number;
}) {
  if (loading && !view) return <Loading what="skills" />;
  if (error && !view) return <ErrorBanner message={error} onRetry={onRetry} />;
  const repo = (view?.skills ?? []).filter((s) => s.projectId !== null);
  const reading = view?.reading ?? [];
  const unreadable = view?.unreadable ?? [];
  if (repo.length === 0 && reading.length === 0 && unreadable.length === 0)
    return fetchedCount === 0 ? (
      <p className="text-xs text-neutral-500" data-testid="skills-none">
        No skills yet. A skill in a project's repository (.claude/skills/ on its default branch)
        shows here under the project, on for every agent.
      </p>
    ) : null;
  type Group = {
    name: string;
    rows: SkillView[];
    reading: string | null;
    unreadable: string | null;
  };
  const byProject = new Map<string, Group>();
  const groupOf = (id: string, name: string): Group => {
    const group = byProject.get(id) ?? { name, rows: [], reading: null, unreadable: null };
    byProject.set(id, group);
    return group;
  };
  for (const s of repo) groupOf(s.projectId as string, s.projectName ?? "A project").rows.push(s);
  for (const r of reading) groupOf(r.projectId, r.projectName).reading = r.line;
  for (const u of unreadable) groupOf(u.projectId, u.projectName).unreadable = u.line;
  return (
    <div className="mt-1 space-y-3" data-testid="skills-repository">
      {[...byProject.entries()].map(([id, g]) => (
        <div key={id} data-testid="skills-project" data-project-id={id}>
          <h3 className="text-sm font-medium">{g.name}</h3>
          {g.reading ? (
            <p className="text-xs text-neutral-500" data-testid="skills-reading">
              {g.reading}
            </p>
          ) : null}
          {g.unreadable ? (
            <p
              className="text-xs text-amber-700 dark:text-amber-300"
              data-testid="skills-unreadable"
            >
              {g.unreadable}
            </p>
          ) : null}
          {g.rows.length ? (
            <ul className="mt-1 space-y-2">
              {g.rows.map((s) => (
                <RepositorySkillRow
                  key={s.key}
                  skill={s}
                  view={view as SkillsView}
                  onChange={onChange}
                />
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function RepositorySkillRow({
  skill,
  view,
  onChange,
}: {
  skill: SkillView;
  view: SkillsView;
  onChange: (next: SkillView) => void;
}) {
  const client = useClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = skill;

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await client.toggleSkill(s.key, !s.enabled));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li
      className="rounded border border-neutral-200 p-3 text-sm dark:border-neutral-800"
      data-testid="skill"
      data-skill-key={s.key}
      data-enabled={s.enabled ? "true" : "false"}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{s.name}</span>
        <span className="text-xs text-neutral-500" data-testid="skill-from">
          {s.from}
        </span>
        {/* A skill that cannot be used has no switch: its problem says why (W8j-skrv-unusablecount). */}
        {s.problem === null ? (
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <button
              type="button"
              role="switch"
              aria-checked={s.enabled}
              aria-label={`${s.enabled ? "Switch off" : "Switch on"} ${s.name}`}
              onClick={() => void toggle()}
              disabled={busy}
              data-testid="skill-toggle"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium ${
                s.enabled
                  ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200"
                  : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
              }`}
            >
              {s.enabled ? "On" : "Off"}
            </button>
          </div>
        ) : null}
      </div>
      {s.description ? (
        <p className="mt-1 text-neutral-700 dark:text-neutral-300">{s.description}</p>
      ) : null}
      <SkillUse skill={s} view={view} onChange={onChange} />
      {error ? (
        <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : null}
    </li>
  );
}

/**
 * A skill's "Used in" line (or why it cannot be used), the files left out because they look
 * like they hold a key, and its "Use in" editor.
 */
export function SkillUse({
  skill,
  view,
  onChange,
}: {
  skill: SkillView;
  view: SkillsView;
  onChange: (next: SkillView) => void;
}) {
  const client = useClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const s = skill;

  const save = async (uses: SkillUseView[]) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await client.setSkillUses(s.key, uses));
      setEditing(false);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="skill-use" data-skill-key={s.key}>
      {s.origin === "fetched" ? (
        // skills-find (SK-25): where a skill added from elsewhere came from and its version, once
        // ("From anthropics/skills, version c0ffee1"; the row's header leaves the version out).
        <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400" data-testid="skill-from">
          {s.from}
        </p>
      ) : null}
      {s.problem ? (
        <p className="mt-1 text-xs text-amber-800 dark:text-amber-300" data-testid="skill-problem">
          {s.problem}
        </p>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className="text-xs text-neutral-600 dark:text-neutral-400" data-testid="skill-used-in">
            Used in: {s.usedIn}
          </p>
          <Button
            variant="ghost"
            onClick={() => setEditing((v) => !v)}
            disabled={busy}
            aria-expanded={editing}
            data-testid="skill-use-in"
          >
            Use in
          </Button>
        </div>
      )}
      {s.note ? (
        <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400" data-testid="skill-note">
          {s.note}
        </p>
      ) : null}
      {editing ? (
        <UseInEditor
          skill={s}
          view={view}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSave={(uses) => void save(uses)}
        />
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The ticks the editor starts from: the skill's uses as they are. */
function initialChoice(skill: SkillView, agentIds: readonly string[]) {
  const anyAll = skill.uses.some((u) => u.agents === "all");
  const agents = new Set<string>(
    anyAll ? agentIds : skill.uses.flatMap((u) => (u.agents === "all" ? [] : u.agents)),
  );
  const allProjects = skill.uses.some((u) => u.project === "all");
  const projects = new Set(skill.uses.filter((u) => u.project !== "all").map((u) => u.project));
  return { agents, allProjects, projects };
}

function UseInEditor({
  skill,
  view,
  busy,
  onCancel,
  onSave,
}: {
  skill: SkillView;
  view: SkillsView;
  busy: boolean;
  onCancel: () => void;
  onSave: (uses: SkillUseView[]) => void;
}) {
  const agentIds = view.agents.map((a) => a.id);
  const [start] = useState(() => initialChoice(skill, agentIds));
  const [agents, setAgents] = useState<Set<string>>(start.agents);
  const [allProjects, setAllProjects] = useState(start.allProjects);
  const [projects, setProjects] = useState<Set<string>>(start.projects);
  const fromRepository = skill.projectId !== null;

  const flip = (set: Set<string>, id: string): Set<string> => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  const chosenAgents: SkillUseView["agents"] = agentIds.every((id) => agents.has(id))
    ? "all"
    : agentIds.filter((id) => agents.has(id));
  const uses = (): SkillUseView[] => {
    if (fromRepository) return [{ project: skill.projectId as string, agents: chosenAgents }];
    if (allProjects) return [{ project: "all", agents: chosenAgents }];
    return view.projects
      .filter((p) => projects.has(p.id))
      .map((p) => ({ project: p.id, agents: chosenAgents }));
  };

  return (
    <form
      className="mt-2 space-y-2 rounded border border-neutral-200 p-2 dark:border-neutral-800"
      data-testid="skill-use-in-editor"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(uses());
      }}
    >
      {fromRepository ? null : (
        <fieldset>
          <legend className="text-xs font-medium">Projects</legend>
          <label className="mr-3 inline-flex items-center gap-1 text-xs">
            <input
              type="checkbox"
              checked={allProjects}
              onChange={() => setAllProjects((v) => !v)}
              data-testid="skill-use-in-all-projects"
            />
            All projects
          </label>
          {view.projects.map((p) => (
            <label key={p.id} className="mr-3 inline-flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={allProjects || projects.has(p.id)}
                disabled={allProjects}
                onChange={() => setProjects((set) => flip(set, p.id))}
                data-testid="skill-use-in-project"
                data-project-id={p.id}
              />
              {p.name}
            </label>
          ))}
        </fieldset>
      )}
      <fieldset>
        <legend className="text-xs font-medium">Agents</legend>
        {view.agents.map((a) => (
          <label key={a.id} className="mr-3 inline-flex items-center gap-1 text-xs">
            <input
              type="checkbox"
              checked={agents.has(a.id)}
              onChange={() => setAgents((set) => flip(set, a.id))}
              data-testid="skill-use-in-agent"
              data-agent-id={a.id}
            />
            {a.label}
          </label>
        ))}
      </fieldset>
      {/* skills-agents (W8j-skdoc-untickmidrun, ADR 0124 amendment): a run's skills are read at its
          start. U-109 fixup (ADR 0124 item 57): a task's run gets their text then, so the switch
          stops later runs and further reads, not the text a running task already has. */}
      <p className="text-xs text-neutral-600 dark:text-neutral-400" data-testid="skill-use-in-when">
        An agent you untick stops using this skill from its next run. Switching the skill off takes
        it out of every later run and stops further reads at once; a task already running keeps the
        text it got when it started.
      </p>
      <div className="flex gap-1">
        <Button type="submit" variant="primary" disabled={busy} data-testid="skill-use-in-save">
          Save
        </Button>
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
