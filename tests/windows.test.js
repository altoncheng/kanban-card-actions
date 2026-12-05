"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

const fakeWindow = (name) => {
  const win = { name };
  win.document = { name: `${name}-doc`, defaultView: win };
  return win;
};

test("runs each setup once per window", () => {
  const hooks = h.windowHooks();
  const seen = [];
  hooks.add((win, doc) => { seen.push(`${win.name}:${doc.name}`); });
  const main = fakeWindow("main");
  const pop = fakeWindow("pop");
  hooks.attach(main);
  hooks.attach(pop);
  hooks.attach(main); // a second window-open for the same window
  assert.deepEqual(seen, ["main:main-doc", "pop:pop-doc"]);
  assert.deepEqual(hooks.windows(), [main, pop]);
});

test("a setup added later reaches attached windows", () => {
  const hooks = h.windowHooks();
  const main = fakeWindow("main");
  hooks.attach(main);
  const seen = [];
  hooks.add((win) => { seen.push(win.name); });
  assert.deepEqual(seen, ["main"]);
});

test("detach cleans up only that window", () => {
  const hooks = h.windowHooks();
  const cleaned = [];
  hooks.add((win) => () => cleaned.push(`a:${win.name}`));
  hooks.add((win) => [() => cleaned.push(`b:${win.name}`), null]);
  hooks.add(() => undefined); // a setup with nothing to clean
  const main = fakeWindow("main");
  const pop = fakeWindow("pop");
  hooks.attach(main);
  hooks.attach(pop);
  hooks.detach(pop);
  assert.deepEqual(cleaned, ["a:pop", "b:pop"]);
  assert.deepEqual(hooks.windows(), [main]);
  hooks.detach(pop); // closing twice does nothing more
  assert.equal(cleaned.length, 2);
});

test("detachAll cleans up every window once", () => {
  const hooks = h.windowHooks();
  let count = 0;
  hooks.add(() => () => count++);
  hooks.attach(fakeWindow("main"));
  hooks.attach(fakeWindow("pop"));
  hooks.detachAll();
  hooks.detachAll();
  assert.equal(count, 2);
  assert.deepEqual(hooks.windows(), []);
});

test("a cleanup that throws doesn't stop the others", () => {
  const hooks = h.windowHooks();
  let ran = false;
  hooks.add(() => () => { throw new Error("boom"); });
  hooks.add(() => () => { ran = true; });
  const pop = fakeWindow("pop");
  hooks.attach(pop);
  const error = console.error;
  console.error = () => {};
  try { hooks.detach(pop); } finally { console.error = error; }
  assert.equal(ran, true);
});

test("isElement works across windows", () => {
  assert.equal(h.isElement({ nodeType: 1 }), true); // an element from any window
  assert.equal(h.isElement({ nodeType: 3 }), false); // text
  assert.equal(h.isElement(null), false);
  assert.equal(h.isElement({}), false);
});
