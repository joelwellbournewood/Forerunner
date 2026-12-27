import { CommandRegistry } from "../registry.ts";
import { autonomySet } from "./autonomy.ts";
import { budgetSet } from "./budget.ts";
import { capabilityGrant } from "./capability.ts";
import { cloudStart, cloudStop } from "./cloud.ts";
import { deviceRevoke } from "./device.ts";
import { emailModeSet } from "./email.ts";
import { memoryRecord } from "./memory.ts";
import { modelSettingsSet } from "./model-settings.ts";
import { noteAdd } from "./note.ts";
import { projectCreate, projectSwitch } from "./project.ts";
import { projectJoin } from "./project-join.ts";
import { repoCreate, repoLink, repoTakeOver, repoUnlink } from "./repo.ts";
import { requestAnswer } from "./request.ts";
import { sessionPause, sessionResume, sessionStart, sessionStop } from "./session.ts";
import { settingsSet } from "./settings.ts";
import { specialistPropose } from "./specialist.ts";
import { summarySpeak } from "./summary.ts";
import {
  taskCreate,
  taskDependencies,
  taskMarkDone,
  taskPause,
  taskReopen,
  taskResume,
  taskSplit,
  taskTransition,
  taskUpdate,
} from "./task.ts";

export * from "./autonomy.ts";
export * from "./budget.ts";
export * from "./capability.ts";
export * from "./cloud.ts";
export * from "./device.ts";
export * from "./email.ts";
export * from "./memory.ts";
export * from "./model-settings.ts";
export * from "./note.ts";
export * from "./project.ts";
export * from "./project-join.ts";
export * from "./repo.ts";
export * from "./request.ts";
export * from "./session.ts";
export * from "./settings.ts";
export * from "./shared.ts";
export * from "./specialist.ts";
export * from "./summary.ts";
export * from "./task.ts";

/** The registry with every built-in command. */
export function defaultRegistry(): CommandRegistry {
  return new CommandRegistry()
    .register(projectSwitch)
    .register(projectCreate)
    .register(taskCreate)
    .register(taskTransition)
    .register(taskPause)
    .register(taskResume)
    .register(taskReopen)
    .register(taskUpdate)
    .register(taskDependencies)
    .register(budgetSet)
    .register(autonomySet)
    .register(sessionStart)
    .register(sessionStop)
    .register(cloudStart)
    .register(cloudStop)
    .register(sessionPause)
    .register(sessionResume)
    .register(capabilityGrant)
    .register(settingsSet)
    .register(noteAdd)
    .register(summarySpeak)
    .register(requestAnswer)
    .register(emailModeSet)
    .register(deviceRevoke)
    .register(memoryRecord)
    .register(modelSettingsSet)
    .register(specialistPropose)
    .register(repoCreate)
    .register(repoTakeOver)
    .register(repoLink)
    .register(repoUnlink)
    .register(projectJoin)
    .register(taskSplit)
    .register(taskMarkDone);
}
