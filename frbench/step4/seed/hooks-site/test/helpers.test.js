import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDate } from "../src/helpers.js";

test("formatDate writes day, short month and year", () => {
  assert.equal(formatDate("2027-01-04T12:00:00Z"), "04 Jan 2027");
});
