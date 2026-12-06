/**
 * sk-stopfix (W8j-sgfu-laterow): the session log's lines around its skills read, which runs once
 * the session's row is written and its stop registered (ADR 0124, amended 2026-12-06). The run
 * indicator and the Sessions list say "reads the project's skills" between the two. No imports:
 * the browser build (the UI's fake daemon, `run-words.ts`) reads these names too.
 */

/** The session begins reading the project's skills (the read can wait on GitHub). */
export const SKILLS_READING_EVENT = "session.skills_reading";

/**
 * The read ended: `{ count, readFailed }`, the skills on for the session and whether the
 * repository could not be read now (the session then has the last list read).
 */
export const SKILLS_READ_EVENT = "session.skills_read";
