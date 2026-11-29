// fixup-w8-l4-leftovers-chat bench walk (stand-in model only).
const fs = require("node:fs");
const path = require("node:path");
const R = require(process.argv[2]);
const name = "fixup-w8-l4-leftovers-chat";
const out = {};

async function main() {
  const { browser, page } = await R.openApp(name, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => {});
    // W1: a repository project with a person question (W8a-left-11, -24).
    const created = await R.api(name, "POST", "/projects", {
      name: "Club site",
      goal: "A site for the club",
      brief: "A small site for the rowing club with the opening hours and a contact page.",
      repos: ["bench/seeded"],
      intake: true,
    });
    const projectId = created.id;
    out.projectId = projectId;
    const pending = await R.until(
      async () => {
        const s = await R.api(name, "GET", `/projects/${projectId}/intake`);
        if (s.state === "failed") throw new Error(`intake failed: ${s.error}`);
        return s.state === "pending" ? s : null;
      },
      90_000,
      1000,
      "the plan",
    );
    await page.goto(`${R.bench(name).uiUrl}/inbox`);
    await page.waitForTimeout(1500);
    out.planCard = await R.step(page, "w1-plan-card");
    const inbox0 = await R.api(name, "GET", "/inbox");
    const plan = inbox0.requests.find((r) => r.id === pending.requestId);
    await R.api(name, "POST", `/requests/${plan.id}/answer`, {
      version: plan.version,
      answer: "approve",
    });
    const card = await R.until(
      async () => {
        const inbox = await R.api(name, "GET", "/inbox");
        return inbox.requests.find(
          (r) =>
            r.projectId === projectId &&
            r.status === "open" &&
            String(r.changeCard?.key ?? "").startsWith("person_questions:"),
        );
      },
      60_000,
      1000,
      "the person card",
    );
    out.personCard = { title: card.title, body: card.body, why: card.why, doc: card.changeCard?.decision_doc };
    await page.goto(`${R.bench(name).uiUrl}/inbox`);
    await page.waitForTimeout(1500);
    const cardEl = page.locator(`[data-request-id="${card.id}"]`);
    await cardEl.scrollIntoViewIfNeeded().catch(() => {});
    out.inboxText = await R.step(page, "w1-inbox-person-card");
    out.cardBodyOnScreen = await cardEl.getByTestId("request-body").innerText().catch(() => null);
    // Answer it through the form.
    const answers = cardEl.getByTestId("person-answer");
    const n = await answers.count();
    for (let i = 0; i < n; i++) await answers.nth(i).fill(`Answer ${i + 1}: the club's own words.`);
    await cardEl.getByTestId("send-answers").click();
    await page.waitForTimeout(2500);
    out.afterSend = await R.step(page, "w1-inbox-after-send");
    // Files: this computer's copy, which does not hold the record.
    await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}/files`);
    await page.waitForTimeout(2000);
    out.filesText = await R.step(page, "w1-files");
    const files = await R.api(name, "GET", `/projects/${projectId}/files`);
    out.files = { folder: files.folder, entries: files.entries.map((e) => e.path) };
    // The Overview's Decisions: the record is listed and opens in Docs.
    await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`);
    await page.waitForTimeout(2000);
    out.overviewText = await R.step(page, "w1-overview-decisions");
    const decisions = await R.api(name, "GET", `/projects/${projectId}/decisions`);
    out.records = decisions.filter((d) => d.kind === "record").map((d) => d.path);
    const record = out.personCard.doc;
    const doc = await R.api(name, "GET", `/projects/${projectId}/docs/${encodeURIComponent(record)}`);
    out.recordHasAnswers = String(doc.content).includes("Answer 1: the club's own words.");
    const ws = path.join(R.bench(name).projectsRoot, projectId, "workspace", ...record.split("/"));
    out.recordInWorkspace = fs.existsSync(ws);
    const link = page.getByText(/project decisions/i).first();
    if (await link.count()) {
      await link.click().catch(() => {});
      await page.waitForTimeout(1500);
      out.docText = await R.step(page, "w1-record-opened");
    }

    // W2: Tasks tab lines (W8b-left-14 rest): Try again on a failed task, Make ready on a draft.
    const tasks = await R.api(name, "GET", `/projects/${projectId}/tasks`);
    out.tasks = tasks.map((t) => [t.title, t.status, t.readyClause]);
    await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}/tasks`);
    await page.waitForTimeout(2000);
    const pausable = page.getByTestId("action-pause").first();
    if (await pausable.count()) {
      await pausable.click();
      await page.getByTestId("confirm-action").click();
      await page.waitForTimeout(1500);
      const resume = page.getByTestId("action-resume").first();
      await resume.click();
      out.resumeExplain = await page.getByTestId("action-explain").innerText();
      out.resumeText = await R.step(page, "w2-resume-line");
      await page.getByTestId("confirm-action").click();
      await page.waitForTimeout(1000);
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(
    path.join(R.bench(name).steps, "walk-result.json"),
    JSON.stringify(out, null, 2),
  );
  console.log(JSON.stringify(out, (k, v) => (/Text$/.test(k) ? undefined : v), 2));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
