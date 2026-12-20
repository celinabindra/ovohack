import assert from "node:assert/strict";
import test from "node:test";
import { paneLayout } from "../../src/frontend/inbox/panes.ts";
import { getWorkspaceData, resetDemo, setPanePreferences } from "../../src/frontend/mocks/session.ts";

const initial = { defaults: {}, current: {} };

test("the inbox uses responsive defaults until a user sets widths", () => {
  assert.deepEqual(paneLayout(initial, 1440, 1216).defaults, { list: 340, details: 340 });
  assert.deepEqual(paneLayout(initial, 1680, 1456).defaults, { list: 370, details: 386 });
  assert.deepEqual(paneLayout(initial, 1920, 1696).defaults, { list: 400, details: 420 });
  const defaults = { list: 420, details: 360 };
  const layout = paneLayout({ defaults, current: { list: 390 } }, 1680, 1456);
  assert.equal(layout.list.width, 390);
  assert.equal(layout.details.width, 360);
  assert.deepEqual(layout.defaults, defaults);
});

test("both splitters leave room to read and recover preferred widths on wider screens", () => {
  const preferences = { defaults: { list: 500, details: 500 }, current: {} };
  const tight = paneLayout(preferences, 1300, 1117);
  assert.equal(tight.list.width, 280);
  assert.equal(tight.list.max + tight.details.width, 1117 - 400);
  assert.equal(tight.details.max + tight.list.width, 1117 - 400);
  const wide = paneLayout(preferences, 1920, 1696);
  assert.equal(wide.list.width, 500);
  assert.equal(wide.details.width, 500);
});

test("resetting one side respects the other side's temporary width", () => {
  const defaults = { list: 350, details: 350 };
  const rightReset = paneLayout({ defaults, current: { list: 390 } }, 1300, 1117);
  assert.equal(rightReset.list.width, 390);
  assert.equal(rightReset.details.width, 327);
  const leftReset = paneLayout({ defaults, current: { details: 390 } }, 1300, 1117);
  assert.equal(leftReset.list.width, 327);
  assert.equal(leftReset.details.width, 390);
});

test("hidden panes take no space in the table, table reader and narrow layouts", () => {
  const table = paneLayout(initial, 1680, 1456, true, true);
  assert.equal(table.list.width + table.details.width, 0);
  const reader = paneLayout(initial, 1680, 1456, true, false);
  assert.equal(reader.list.width, 0);
  assert.equal(reader.details.width, 386);
  const tablet = paneLayout(initial, 800, 800);
  assert.equal(tablet.list.max, 400);
  assert.equal(tablet.details.width, 0);
  const mobile = paneLayout(initial, 760, 760);
  assert.equal(mobile.list.width + mobile.details.width, 0);
});

test("pane preferences are personal and reset with the demo", () => {
  resetDemo();
  setPanePreferences("manager", { defaults: { list: 380 }, current: {} });
  setPanePreferences("creator", { defaults: {}, current: { details: 425 } });
  const { panePreferences } = getWorkspaceData();
  assert.equal(panePreferences.manager.defaults.list, 380);
  assert.equal(panePreferences.creator.current.details, 425);
  resetDemo();
  assert.deepEqual(getWorkspaceData().panePreferences, {});
});
