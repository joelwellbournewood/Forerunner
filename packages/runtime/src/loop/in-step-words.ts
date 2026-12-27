import type { InStepChoice, InStepGoneAnswer, InStepStays } from "@forerunner/capabilities";
import type { JsonObject } from "@forerunner/state";

/** The words of a project whose folder and GitHub repository are kept in step (ADR 0135). */

export const IN_STEP_CONFLICT_KEY = "in_step:conflict";
export const IN_STEP_FIRST_KEY = "in_step:first";
export const IN_STEP_GONE_KEY = "in_step:many_gone";
export const IN_STEP_KEYS = [IN_STEP_CONFLICT_KEY, IN_STEP_FIRST_KEY, IN_STEP_GONE_KEY] as const;

/** The card's options and what each one means. */
export const CONFLICT_OPTIONS: Record<string, InStepChoice> = {
  "Keep the folder's": "folder",
  "Keep GitHub's": "github",
  "Keep both": "both",
};
export const FIRST_OPTIONS: Record<string, "yes" | "no"> = {
  "Yes, keep them in step": "yes",
  "Not now": "no",
};
export const GONE_OPTIONS: Record<string, InStepGoneAnswer["choice"]> = {
  "Put them back": "put_back",
  "Remove them there too": "remove",
};

export const filesCount = (n: number): string =>
  `${n.toLocaleString("en-US")} file${n === 1 ? "" : "s"}`;

/** "index.html, menu.css and 3 more". */
export function filesNamed(files: readonly string[], max = 3): string {
  const shown = files.slice(0, max);
  const more = files.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length > 1
    ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`
    : (shown[0] ?? "");
}

export interface InStepCardWords {
  title: string;
  body: string;
  explain: Record<string, string>;
}

export function conflictCard(
  files: readonly { file: string; folder: string | null; github: string | null }[],
  repository: string,
): InStepCardWords {
  const [one] = files;
  if (files.length === 1 && one) {
    const how =
      one.folder === null
        ? "It was removed from your folder and changed on GitHub."
        : one.github === null
          ? "It was changed in your folder and removed on GitHub."
          : "It was changed in your folder and on GitHub, in the same lines.";
    return {
      title: `Which "${one.file}" counts?`,
      body: `${how} Both stay as they are until you choose; everything else goes on.`,
      explain: {
        "Keep the folder's":
          one.folder === null
            ? "Removes it on GitHub too."
            : `Your folder's version goes to ${repository}.`,
        "Keep GitHub's":
          one.github === null
            ? "Removes it from your folder too."
            : "GitHub's version replaces the one in your folder.",
        "Keep both":
          one.folder === null || one.github === null
            ? "The file stays, with the changes, on both sides."
            : 'Your version keeps its name; GitHub\'s is put beside it as "… (from GitHub)".',
      },
    };
  }
  return {
    title: `Which version of ${filesCount(files.length)} counts?`,
    body: `They differ between your folder and ${repository}. Both sides stay as they are until you choose; everything else goes on.`,
    explain: {
      "Keep the folder's": `For all of them, your folder's version goes to ${repository}.`,
      "Keep GitHub's": "For all of them, GitHub's version replaces the one in your folder.",
      "Keep both":
        'Your versions keep their names; GitHub\'s are put beside them as "… (from GitHub)".',
    },
  };
}

/**
 * Why the person is asked before anything is copied: everyone could read it; the repository was
 * made anew; the two have nothing in common; or nobody said that they belong together.
 */
export type FirstWhy = "public" | "remade" | "apart" | "found";

export function firstCard(p: {
  repository: string;
  why: FirstWhy;
  up: readonly string[];
  down: readonly string[];
  conflicts: number;
}): InStepCardWords {
  const parts = [
    p.up.length
      ? `${filesCount(p.up.length)} of your folder would go to GitHub (${filesNamed(p.up)}).`
      : "",
    p.down.length
      ? `${filesCount(p.down.length)} of GitHub would come into your folder (${filesNamed(p.down)}).`
      : "",
    p.conflicts
      ? `${filesCount(p.conflicts)} ${p.conflicts === 1 ? "differs" : "differ"}; you are asked which version counts.`
      : "",
  ].filter(Boolean);
  const why = {
    public: `${p.repository} is public: everyone can read what is put there.`,
    remade: `${p.repository} was deleted and made again on GitHub, or its history was replaced.`,
    apart: `Your folder and ${p.repository} have no file in common yet. Check that they belong together.`,
    found: `${p.repository} is linked to this project. Forerunner can keep it and the project's folder the same.`,
  }[p.why];
  return {
    title:
      p.why === "public"
        ? "Put this folder's files on GitHub, where everyone can read them?"
        : `Keep this folder and ${p.repository} in step?`,
    body: [why, ...parts].join(" "),
    explain: {
      "Yes, keep them in step": "Does this now, and keeps both the same from then on.",
      "Not now": "Nothing is copied. You can still say yes on the project's page.",
    },
  };
}

export function goneCard(
  side: "folder" | "github",
  gone: number,
  of: number,
  repository: string,
): InStepCardWords {
  const [here, there] = side === "folder" ? ["your folder", "GitHub"] : ["GitHub", "your folder"];
  return {
    title: `${gone} of ${filesCount(of)} are gone from ${here}`,
    body: `Were they removed on purpose? Until you answer, nothing is copied between your folder and ${repository}.`,
    explain: {
      "Put them back": `Copies them back from ${there}.`,
      "Remove them there too": `Removes them from ${there} too. GitHub's history keeps them.`,
    },
  };
}

/** What a card says once it was answered. */
export function inStepOutcome(card: JsonObject): string | null {
  return typeof card.outcome === "string" ? card.outcome : null;
}

const STAYS: Record<InStepStays, { folder: string; github: string }> = {
  keys: {
    folder: "its name says it holds a password or a key",
    github: "its name says it holds a password or a key",
  },
  local_only: { folder: 'it is in "Local only"', github: 'it is in "Local only"' },
  ignored: {
    folder: '".gitignore" names it, so another person\'s Forerunner cannot find this project by it',
    github: '".gitignore" names it',
  },
  link: { folder: "it is a link to another file", github: "it is a link to another file" },
  repository: {
    folder: "it is a repository of its own",
    github: "it is another repository inside this one",
  },
  big: { folder: "it is larger than 50 MB", github: "it is larger than 50 MB" },
  name: {
    folder: "GitHub cannot keep it under this name",
    github: "this computer cannot keep it under this name",
  },
  clash: {
    folder: "a folder on GitHub has the same name",
    github: "a folder here has the same name",
  },
};
export const staysWords = (s: { side: "folder" | "github"; why: InStepStays }): string =>
  STAYS[s.why][s.side];

/** The commit on GitHub: the tasks it carries, or that the person changed the files. */
export function inStepCommitMessage(o: {
  added: readonly string[];
  takenOut: readonly string[];
  files: readonly string[];
}): string {
  const titles = [...o.added, ...o.takenOut.map((t) => `Take out: ${t}`)].map((t) =>
    t.replace(/\s+/g, " ").trim(),
  );
  const first = titles[0];
  const subject = !first
    ? o.files.length === 1
      ? `Change ${o.files[0]}`
      : `Change ${filesCount(o.files.length)}`
    : titles.length === 1
      ? first
      : `${first} and ${titles.length - 1} more`;
  const cut = subject.length > 72 ? `${subject.slice(0, 71)}…` : subject;
  return titles.length > 1 ? `${cut}\n\n${titles.map((t) => `- ${t}`).join("\n")}` : cut;
}

/** The change's sentence in the timeline and under Changes; `gone`: of the files, the removed ones. */
export function carriedSentence(o: {
  up: readonly string[];
  down: readonly string[];
  gone?: readonly string[];
  tasks: readonly string[];
  pull: number | null;
}): string {
  const gone = new Set(o.gone);
  const split = (files: readonly string[]) => [
    files.filter((f) => !gone.has(f)),
    files.filter((f) => gone.has(f)),
  ];
  const [sent = [], removedThere = []] = split(o.up);
  const [brought = [], removedHere = []] = split(o.down);
  const to = o.pull ? `in pull request #${o.pull} on GitHub` : "on GitHub";
  const titles = o.tasks.slice(0, 2).map((t) => `"${t.replace(/\s+/g, " ").trim()}"`);
  const more = o.tasks.length > 2 ? ` and ${o.tasks.length - 2} more` : "";
  const named = o.up.length ? `${titles.join(", ")}${more} (${filesNamed(o.up)})` : "";
  const put = (what: string) => (o.pull ? `Put ${what} ${to}.` : `Sent ${what} to GitHub.`);
  return [
    ...(titles.length && named
      ? [put(named)]
      : [
          sent.length ? put(filesNamed(sent)) : "",
          removedThere.length ? `Removed ${filesNamed(removedThere)} ${to}.` : "",
        ]),
    brought.length ? `Brought ${filesNamed(brought)} from GitHub into the folder.` : "",
    removedHere.length ? `Removed ${filesNamed(removedHere)} from the folder, as on GitHub.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
