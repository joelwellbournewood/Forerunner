# Additions for step F (real-model check), collected by the session lead

## From the sc10 investigation (wf_8a2cd24b-9d0, 2026-12-06 14:20 UTC)
The stand-in plan pagesTasks gave two independent tasks criteria that name a sibling task's file (index.html), and the stand-in critic sent them back 4 times each. That was a stand-in gap, fixed in testenv. The same shape is a live risk:
- the intake prompt (packages/runtime/src/session/intake.ts:2671-2690) does not say a task's criteria may name only files the task or its dependsOn make;
- the critic is not told that a file sits in a sibling task's unmerged pull request.
Live check: on the real model, plan a three-page site where the sitemap and README have no dependsOn on the home page. Read each task's criteria. Count the send-backs per task, and the tasks that reach needs_human. The bar is no task sent back for a file that only a sibling's unmerged pull request holds. If it happens, it is a product item (a false picture and paid runs); route it.
