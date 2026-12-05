import { usedInLine } from "@forerunner/runtime/skills/uses";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  ApiError,
  describeError,
  type SkillSearchView,
  type SkillSourceView,
  type SkillsView,
  type SkillUseView,
  type SkillView,
} from "../api/client.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Button, ErrorBanner, Field, INPUT_CLASS, Loading } from "../components/ui.tsx";
import { useAsync } from "../lib/use-async.ts";
import { useClient, useUiState } from "../store/context.tsx";

/**
 * skills-find (SK-20; ADR 0124 amendment 2026-12-05): Find skills. The person's trusted sources
 * (Add, Remove; each says when it was read and, when it cannot be read now, why), a search over
 * every source's skills (name, description, license, source), and Fetch with one press for the
 * agents and projects chosen in "Use in" (starting at the open project, or all projects when
 * none is open, and every agent). A name fetched already offers "Replace the one from <source>"
 * (its uses are kept). Every refusal is the daemon's sentence. Nothing here reaches a model.
 */
export function FindSkillsDialog({
  open,
  onClose,
  view,
  onFetched,
}: {
  open: boolean;
  onClose: () => void;
  /** The Skills group's view: the agents and projects "Use in" offers. */
  view: SkillsView | null;
  onFetched: (skill: SkillView) => void;
}) {
  const client = useClient();
  const activeProjectId = useUiState((s) => s.activeProjectId);
  const sources = useAsync(
    (signal) => (open ? client.skillSources(signal) : Promise.resolve(null)),
    [client, open],
  );
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<SkillSearchView | null>(null);
  const [searching, setSearching] = useState(false);
  const [address, setAddress] = useState("");
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const agentIds = (view?.agents ?? []).map((a) => a.id);
  const openProject =
    activeProjectId && view?.projects.some((p) => p.id === activeProjectId)
      ? activeProjectId
      : null;
  const [allProjects, setAllProjects] = useState(openProject === null);
  const [projects, setProjects] = useState<Set<string>>(
    () => new Set(openProject ? [openProject] : []),
  );
  const [agents, setAgents] = useState<Set<string>>(() => new Set(agentIds));
  // The dialog starts at the open project and every agent each time it opens (once the Skills
  // group's view is read); a later read of the view (after a Fetch) keeps what was chosen.
  const seeded = useRef(false);
  useEffect(() => {
    if (!open) {
      seeded.current = false;
      return;
    }
    if (seeded.current || !view) return;
    seeded.current = true;
    setAllProjects(openProject === null);
    setProjects(new Set(openProject ? [openProject] : []));
    setAgents(new Set(view.agents.map((a) => a.id)));
    setError(null);
    setNotice(null);
  }, [open, openProject, view]);

  const shownSources: SkillSourceView[] = found?.sources ?? sources.data?.sources ?? [];
  const chosenAgents: SkillUseView["agents"] =
    agentIds.length > 0 && agentIds.every((id) => agents.has(id))
      ? "all"
      : agentIds.filter((id) => agents.has(id));
  const uses: SkillUseView[] = allProjects
    ? [{ project: "all", agents: chosenAgents }]
    : (view?.projects ?? [])
        .filter((p) => projects.has(p.id))
        .map((p) => ({ project: p.id, agents: chosenAgents }));
  const projectName = (id: string) => view?.projects.find((p) => p.id === id)?.name ?? null;
  const useWords = usedInLine(uses, projectName, view?.agents ?? []);

  const flip = (set: Set<string>, id: string): Set<string> => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const search = async (e?: FormEvent) => {
    e?.preventDefault();
    setSearching(true);
    setError(null);
    try {
      setFound(await client.searchSkills(query.trim()));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSearching(false);
    }
  };

  const act = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  };

  const addSource = (e: FormEvent) => {
    e.preventDefault();
    if (!address.trim()) return;
    void act("add-source", async () => {
      const added = await client.addSkillSource(address.trim(), folder.trim() || null);
      setAddress("");
      setFolder("");
      sources.reload();
      if (found) await search();
      setNotice(`${added.label} added. ${added.status}`);
    });
  };

  const removeSource = (s: SkillSourceView) =>
    void act(`remove-${s.id}`, async () => {
      await client.removeSkillSource(s.id);
      sources.reload();
      if (found) await search();
      setNotice(`${s.label} is no longer a source.`);
    });

  const fetchSkill = (r: SkillSearchView["results"][number], replace: boolean) =>
    void act(`fetch-${r.sourceId}-${r.folder}`, async () => {
      if (uses.length === 0 || chosenAgents.length === 0) {
        setError("Choose at least one project and one agent in Use in.");
        return;
      }
      try {
        const skill = await client.fetchSkill({
          sourceId: r.sourceId,
          folder: r.folder,
          uses,
          ...(replace ? { replace: true } : {}),
        });
        onFetched(skill);
        setNotice(
          replace
            ? `${skill.name} now comes from ${r.source}; it keeps where it was used.`
            : `${skill.name} fetched. Used in: ${skill.usedIn}.`,
        );
        await search();
      } catch (err) {
        // A name fetched already: the search result offers Replace.
        if (err instanceof ApiError && err.status === 409) await search();
        throw err;
      }
    });

  return (
    <Dialog open={open} onClose={onClose} title="Find skills" testId="find-skills-dialog" wide>
      <div className="space-y-3">
        <section aria-labelledby="skill-sources-title" data-testid="skill-sources">
          <h3 id="skill-sources-title" className="text-sm font-semibold">
            Sources you trust
          </h3>
          {sources.loading && !sources.data ? <Loading what="sources" /> : null}
          {sources.error ? <ErrorBanner message={sources.error} onRetry={sources.reload} /> : null}
          <ul className="mt-1 space-y-1">
            {shownSources.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center gap-2 text-sm"
                data-testid="skill-source"
                data-source-id={s.id}
              >
                <span className="font-medium">{s.label}</span>
                <span
                  className="w-full text-xs text-neutral-600 md:w-auto md:flex-1 dark:text-neutral-400"
                  data-testid="skill-source-status"
                >
                  {s.status}
                </span>
                <Button
                  variant="ghost"
                  onClick={() => removeSource(s)}
                  disabled={busy !== null}
                  data-testid="skill-source-remove"
                >
                  Remove
                </Button>
              </li>
            ))}
            {sources.data && shownSources.length === 0 ? (
              <li className="text-xs text-neutral-500">No sources yet: add one below.</li>
            ) : null}
          </ul>
          <form onSubmit={addSource} className="mt-2 flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <Field
                label="Add a source"
                hint="A GitHub repository as owner/name, an https address of a git repository, or a folder on this computer."
              >
                <input
                  className={INPUT_CLASS}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="owner/name"
                  data-testid="skill-source-address"
                />
              </Field>
            </div>
            <div className="w-40">
              <Field label="Folder inside (optional)">
                <input
                  className={INPUT_CLASS}
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                  placeholder="skills"
                  data-testid="skill-source-folder"
                />
              </Field>
            </div>
            <Button
              type="submit"
              disabled={busy !== null || !address.trim()}
              data-testid="skill-source-add"
            >
              {busy === "add-source" ? "Adding…" : "Add"}
            </Button>
          </form>
        </section>

        <fieldset className="rounded border border-neutral-200 p-2 dark:border-neutral-800">
          <legend className="text-xs font-medium">Use in</legend>
          <p className="text-xs text-neutral-600 dark:text-neutral-400" data-testid="find-use-in">
            {useWords}
          </p>
          <div className="mt-1">
            <label className="mr-3 inline-flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={allProjects}
                onChange={() => setAllProjects((v) => !v)}
                data-testid="find-use-in-all-projects"
              />
              All projects
            </label>
            {(view?.projects ?? []).map((p) => (
              <label key={p.id} className="mr-3 inline-flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={allProjects || projects.has(p.id)}
                  disabled={allProjects}
                  onChange={() => setProjects((set) => flip(set, p.id))}
                  data-testid="find-use-in-project"
                  data-project-id={p.id}
                />
                {p.name}
              </label>
            ))}
          </div>
          <div className="mt-1">
            {(view?.agents ?? []).map((a) => (
              <label key={a.id} className="mr-3 inline-flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={agents.has(a.id)}
                  onChange={() => setAgents((set) => flip(set, a.id))}
                  data-testid="find-use-in-agent"
                  data-agent-id={a.id}
                />
                {a.label}
              </label>
            ))}
          </div>
        </fieldset>

        <form onSubmit={(e) => void search(e)} className="flex flex-wrap items-center gap-2">
          <input
            className={`${INPUT_CLASS} min-w-48 flex-1`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="pdf, spreadsheets, release notes…"
            aria-label="Search every source"
            data-testid="skill-search"
          />
          <Button type="submit" disabled={searching} data-testid="skill-search-submit">
            {searching ? "Searching…" : "Search"}
          </Button>
        </form>
        {found ? (
          <ul className="max-h-80 space-y-1 overflow-auto" data-testid="skill-results">
            {found.results.map((r) => (
              <li
                key={`${r.sourceId}:${r.folder}`}
                className="flex flex-wrap items-center gap-2 rounded border border-neutral-200 px-2 py-1 text-sm dark:border-neutral-800"
                data-testid="skill-result"
                data-name={r.name}
                data-source-id={r.sourceId}
              >
                <span className="font-medium">{r.name}</span>
                <span className="text-xs text-neutral-500" data-testid="skill-result-source">
                  from {r.source}
                </span>
                <span className="w-full text-xs text-neutral-600 dark:text-neutral-400">
                  {r.description}
                </span>
                <span className="text-xs text-neutral-500" data-testid="skill-result-license">
                  {r.license ? `License: ${r.license}` : "Its SKILL.md names no license."}
                </span>
                <span className="ml-auto">
                  {r.fetchedKey ? (
                    <span className="text-xs text-green-800 dark:text-green-300">Fetched</span>
                  ) : r.takenFrom ? (
                    <Button
                      onClick={() => fetchSkill(r, true)}
                      disabled={busy !== null}
                      data-testid="skill-replace"
                    >
                      Replace the one from {r.takenFrom}
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      onClick={() => fetchSkill(r, false)}
                      disabled={busy !== null}
                      data-testid="skill-fetch"
                    >
                      {busy === `fetch-${r.sourceId}-${r.folder}` ? "Fetching…" : "Fetch"}
                    </Button>
                  )}
                </span>
              </li>
            ))}
            {found.results.length === 0 ? (
              <li className="text-sm text-neutral-500">No skill in your sources matches.</li>
            ) : null}
          </ul>
        ) : null}
        {notice ? (
          <output className="block text-sm" data-testid="find-skills-notice">
            {notice}
          </output>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
