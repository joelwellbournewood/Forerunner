// A vitest reporter that writes, for every test file, the duration of each top-level describe
// (its hooks included) and of each case, to the JSON file named by SPLIT_TIMES_OUT.
import { writeFileSync } from "node:fs";

export default class SuiteTimesReporter {
  onTestRunEnd(testModules) {
    const out = [];
    for (const mod of testModules) {
      const file = mod.task;
      const entry = {
        file: file.filepath,
        duration: file.result?.duration ?? null,
        collectDuration: file.collectDuration ?? null,
        setupDuration: file.setupDuration ?? null,
        environmentLoad: file.environmentLoad ?? null,
        prepareDuration: file.prepareDuration ?? null,
        suites: [],
      };
      const walk = (task, path) => {
        for (const t of task.tasks ?? []) {
          const p = [...path, t.name];
          if (t.type === "suite") {
            if (path.length === 0)
              entry.suites.push({
                name: t.name,
                duration: t.result?.duration ?? null,
                startTime: t.result?.startTime ?? null,
                state: t.result?.state ?? t.mode,
                tests: [],
              });
            walk(t, p);
          } else {
            const top = entry.suites.at(-1);
            const rec = {
              name: p.join(" > "),
              duration: t.result?.duration ?? null,
              startTime: t.result?.startTime ?? null,
              state: t.result?.state ?? t.mode,
            };
            if (path.length === 0) entry.suites.push({ name: `(file) ${t.name}`, tests: [rec] });
            else top?.tests.push(rec);
          }
        }
      };
      walk(file, []);
      out.push(entry);
    }
    writeFileSync(process.env.SPLIT_TIMES_OUT, JSON.stringify(out, null, 1));
  }
}
