"use strict";
// Reviewer's walk of skills-find on bench review-skills-find: refusals, Replace, an unreachable
// source, unusable repository skills, Remove, the URL field refusal, and the Inbox.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_4ba92a5a-1ca-2/scripts/bench/recorder.cjs");

const NAME = "review-skills-find";
const ROOT = "/tmp/frbench/review-skills-find";
const result = JSON.parse(fs.readFileSync(`${ROOT}/steps/review-skills.json`, "utf8"));
const PROJECT = result.project;
const out = (s) => console.log(`[walk] ${s}`);
const git = (cwd, args) =>
  execFileSync("git", ["-c", "user.name=P", "-c", "user.email=p@bench.invalid", ...args], {
    cwd,
    encoding: "utf8",
  }).trim();

function makeSource2() {
  const dir = `${ROOT}/src2`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  const put = (rel, text) => {
    const p = path.join(dir, ...rel.split("/"));
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
  };
  const md = (n, d) => `---\nname: ${n}\ndescription: ${d}\nlicense: MIT\n---\nUse ${n}.\n`;
  put("skills/pdf/SKILL.md", md("pdf", "Another pdf skill for forms."));
  put("skills/pdf/scripts/fill.sh", "echo fill\n");
  put("skills/keyed/SKILL.md", md("keyed", "A skill with a key file."));
  put("skills/keyed/creds.txt", `aws = ${"AKIA"}${"ABCDEFGHIJKLMNOP"}\n`);
  put("skills/winny/SKILL.md", md("winny", "A skill with Windows names."));
  put("skills/winny/CON.txt", "x\n");
  put("skills/winny/trail.", "x\n");
  put("skills/winny/ok.txt", "x\n");
  put("skills/huge/SKILL.md", md("huge", "A skill too large."));
  put("skills/huge/blob.bin", "0".repeat(11 * 1024 * 1024));
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "skills"]);
  return dir;
}

function pushBadSkills() {
  const b = R.bench(NAME);
  const bare = path.join(path.dirname(b.home), "githost", "bench", "seeded");
  const bareDir = fs.existsSync(bare) ? bare : `${bare}.git`;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "frbench-rv-"));
  try {
    git(work, ["clone", "-q", bareDir, "c"]);
    const d = path.join(work, "c");
    fs.mkdirSync(path.join(d, ".claude/skills/Bad_Name"), { recursive: true });
    fs.writeFileSync(
      path.join(d, ".claude/skills/Bad_Name/SKILL.md"),
      "---\nname: Bad_Name\ndescription: bad\n---\nx\n",
    );
    fs.mkdirSync(path.join(d, ".claude/skills/nodesc"), { recursive: true });
    fs.writeFileSync(path.join(d, ".claude/skills/nodesc/SKILL.md"), "---\nname: nodesc\n---\nx\n");
    git(d, ["add", "-A"]);
    git(d, ["commit", "-q", "-m", "bad skills"]);
    git(d, ["push", "-q", "origin", "HEAD:main"]);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return bareDir;
}

(async () => {
  const report = {};
  const { browser, page } = await R.openApp(NAME, { path: "/extensions" });
  try {
    // 1. SK-24: a skill folder address in the Add dialog's URL field.
    await page.getByRole("button", { name: "Add", exact: true }).first().click();
    await page.getByTestId("add-url").fill("https://github.com/anthropics/skills/tree/main/skills/pdf");
    await page.getByTestId("add-url-submit").click();
    await page.waitForTimeout(800);
    report.sk24 = await R.step(page, "rv-sk24-url-refusal");
    await page.keyboard.press("Escape");
    await page.goto(`${R.bench(NAME).uiUrl}/extensions`);
    await page.waitForLoadState("networkidle").catch(() => undefined);

    // 2. A second source with pdf (same name), a keyed skill, Windows names and a huge skill.
    const src2 = makeSource2();
    await page.getByTestId("find-skills").click();
    const dlg = page.getByTestId("find-skills-dialog");
    await dlg.getByTestId("skill-source-address").fill(src2);
    await dlg.getByTestId("skill-source-folder").fill("skills");
    await dlg.getByTestId("skill-source-add").click();
    await page.waitForTimeout(1500);
    await dlg.getByTestId("skill-search").fill("");
    await dlg.getByTestId("skill-search-submit").click();
    await page.waitForTimeout(1500);
    report.allResults = await R.step(page, "rv-find-all-results");
    const resultOf = (name, src) =>
      dlg.locator(`[data-testid="skill-result"][data-name="${name}"]`).filter({ hasText: src });

    // 3. keyed: refused with its sentence.
    await resultOf("keyed", "src2").getByTestId("skill-fetch").click();
    await page.waitForTimeout(1500);
    report.keyed = await R.step(page, "rv-find-keyed-refused");
    // 4. huge: refused with its sentence.
    await resultOf("huge", "src2").getByTestId("skill-fetch").click();
    await page.waitForTimeout(1500);
    report.huge = await R.step(page, "rv-find-huge-refused");
    // 5. winny: fetched, Windows names left out.
    await resultOf("winny", "src2").getByTestId("skill-fetch").click();
    await page.waitForTimeout(1500);
    report.winny = await R.step(page, "rv-find-winny-fetched");
    // 6. pdf from src2: the result offers Replace (name taken by the first source's pdf).
    const pdf2 = resultOf("pdf", "src2");
    report.pdf2Buttons = await pdf2.innerText();
    await pdf2.getByTestId("skill-replace").click();
    await page.waitForTimeout(1500);
    report.replace = await R.step(page, "rv-find-pdf-replaced");
    await dlg.getByRole("button", { name: /close|×/i }).first().click().catch(() => page.keyboard.press("Escape"));
    await page.waitForTimeout(1000);
    report.extAfter = await R.step(page, "rv-extensions-after-replace-winny");

    // 7. The inbox has no card for any of this.
    const inbox = await R.api(NAME, "GET", "/inbox");
    report.inbox = JSON.stringify(inbox).slice(0, 1500);

    // 8. The source out of reach: its folder moved away, search again.
    fs.renameSync(src2, `${src2}-gone`);
    // Force a read: refresh (as Check for updates).
    await R.apiRaw(NAME, "POST", "/skills/sources/refresh");
    await page.getByTestId("find-skills").click();
    await page.waitForTimeout(1500);
    await dlg.getByTestId("skill-search").fill("pdf");
    await dlg.getByTestId("skill-search-submit").click();
    await page.waitForTimeout(1500);
    report.unreachable = await R.step(page, "rv-find-source-unreachable");
    fs.renameSync(`${src2}-gone`, src2);
    await page.keyboard.press("Escape");

    // 9. Unusable repository skills: Bad_Name and nodesc pushed to the project's repository.
    const bare = pushBadSkills();
    report.bare = bare;
    await page.goto(`${R.bench(NAME).uiUrl}/extensions`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(2000);
    report.unusable = await R.step(page, "rv-extensions-unusable");
    report.skillsApi = JSON.stringify(
      ((await R.api(NAME, "GET", "/skills")).skills ?? []).map((s) => [s.name, s.enabled, s.problem, s.from]),
    );
    const toggle = await R.apiRaw(
      NAME,
      "POST",
      `/skills/${encodeURIComponent(`repo:${PROJECT}:nodesc`)}/toggle`,
      { enabled: true },
    );
    report.toggleUnusable = JSON.stringify(toggle);

    // 10. The git host out of reach for the repository: API cut and the bare repository moved.
    execFileSync("node", ["scripts/bench/cut.mjs", NAME, "github", "off"], {
      cwd: "/home/user/Forerunner/.claude/worktrees/wf_4ba92a5a-1ca-2",
      encoding: "utf8",
    });
    fs.renameSync(bare, `${bare}-away`);
    await page.goto(`${R.bench(NAME).uiUrl}/extensions`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(4000);
    report.repoDown = await R.step(page, "rv-extensions-repo-unreachable");
    fs.renameSync(`${bare}-away`, bare);
    execFileSync("node", ["scripts/bench/cut.mjs", NAME, "github", "on"], {
      cwd: "/home/user/Forerunner/.claude/worktrees/wf_4ba92a5a-1ca-2",
      encoding: "utf8",
    });

    // 11. Remove the fetched winny on its row.
    const row = page.getByTestId("extension").filter({ hasText: "winny" }).first();
    await row.getByTestId("extension-remove").click();
    await row.getByTestId("extension-remove-confirm").click();
    await page.waitForTimeout(1500);
    report.removed = await R.step(page, "rv-extensions-winny-removed");
    report.skillsAfterRemove = JSON.stringify(
      ((await R.api(NAME, "GET", "/skills")).skills ?? []).map((s) => [s.name, s.origin, s.from]),
    );
  } catch (e) {
    report.error = String(e && e.stack ? e.stack : e);
    await R.step(page, "rv-error").catch(() => undefined);
  } finally {
    fs.writeFileSync(`${ROOT}/steps/rv-walk.json`, JSON.stringify(report, null, 1));
    await browser.close();
  }
  out("done");
})();
