import assert from "node:assert/strict";
import test from "node:test";
import { isUnclear } from "../src/routes/chat.js";

test("greetings are not treated as document questions", () => {
  for (const greeting of [
    "hello",
    "Hi!",
    "hey",
    "good morning",
    "  Hello.  ",
    "yooo",
    "yoo",
    "yo",
    "howdy",
    "what's up",
    "sup",
    "hi there",
    "hey all",
    "good morning everyone",
  ]) {
    assert.equal(isUnclear(greeting), true, greeting);
  }
});

test("real short questions are still asked", () => {
  for (const question of ["CGPA?", "email?", "where did he work?", "What is the notice period?", "hi, what is the notice period?"]) {
    assert.equal(isUnclear(question), false, question);
  }
});

test("filler is still caught", () => {
  for (const filler of ["ok", "hmm", "yurr", "thanks", "..."]) {
    assert.equal(isUnclear(filler), true, filler);
  }
});
