import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer } from "vite";

let vite;
let ManagerDashboard;
let usePagination;
let AuthProvider;
let NotificationProvider;
let SiteProvider;
let ApprovalCountsProvider;
let PopupProvider;
let RealtimeProvider;

before(async () => {
  if (!globalThis.localStorage) {
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
  if (!globalThis.sessionStorage) {
    globalThis.sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }

  vite = await createServer({
    root: process.cwd(),
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });
  ({ default: ManagerDashboard } = await vite.ssrLoadModule("/src/pages/dashboard/ManagerDashboard.jsx"));
  ({ usePagination } = await vite.ssrLoadModule("/src/hooks/usePagination.js"));
  ({ AuthProvider } = await vite.ssrLoadModule("/src/context/AuthContext.jsx"));
  ({ NotificationProvider } = await vite.ssrLoadModule("/src/context/NotificationContext.jsx"));
  ({ SiteProvider } = await vite.ssrLoadModule("/src/context/SiteContext.jsx"));
  ({ ApprovalCountsProvider } = await vite.ssrLoadModule("/src/context/ApprovalCountsContext.jsx"));
  ({ PopupProvider } = await vite.ssrLoadModule("/src/context/PopupContext.jsx"));
  ({ RealtimeProvider } = await vite.ssrLoadModule("/src/context/RealtimeContext.jsx"));
});

after(async () => {
  await vite?.close();
});

function renderManagerDashboard(initialData) {
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(
        PopupProvider,
        null,
        React.createElement(
          AuthProvider,
          null,
          React.createElement(
            RealtimeProvider,
            null,
            React.createElement(
              NotificationProvider,
              null,
              React.createElement(
                SiteProvider,
                null,
                React.createElement(
                  ApprovalCountsProvider,
                  null,
                  React.createElement(ManagerDashboard, { initialData })
                )
              )
            )
          )
        )
      )
    )
  );
}

describe("BUG-001: ManagerDashboard & usePagination", () => {
  it("renders attendance timeline for a manager with >10 records without crashing", () => {
    const dailyWork = Array.from({ length: 15 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, "0")}`,
      punch_in: "09:00 AM",
      punch_out: i === 14 ? "Pending" : "06:00 PM",
      work_hours: i === 14 ? 0 : 9,
    }));

    const html = renderManagerDashboard({
      own_summary: {
        total_working_hours: 126,
        leave_balance: 8,
        leaves_taken: 2,
        pending_approvals: 1,
        total_leaves_allocated: 10,
        daily_work: dailyWork,
      },
    });

    assert.match(html, /My Attendance Timeline/);
    assert.match(html, /09:00 AM/);
    assert.match(html, /9\.00 hrs/);
    assert.match(html, /15/);
    assert.match(html, /records/);
    assert.doesNotMatch(html, /No attendance records available yet/);
  });

  it("renders empty state when manager has 0 attendance records", () => {
    const html = renderManagerDashboard({
      own_summary: {
        total_working_hours: 0,
        leave_balance: 10,
        leaves_taken: 0,
        pending_approvals: 0,
        total_leaves_allocated: 10,
        daily_work: [],
      },
    });

    assert.match(html, /No attendance records available yet\./);
  });

  it("handles undefined/null daily_work defensively without calling .map on undefined", () => {
    const html = renderManagerDashboard({
      own_summary: {
        total_working_hours: 0,
        leave_balance: 0,
        leaves_taken: 0,
        pending_approvals: 0,
        total_leaves_allocated: 0,
        daily_work: undefined,
      },
    });

    assert.match(html, /No attendance records available yet\./);
  });

  it("usePagination returns pageItems (not paginatedItems) and handles 0, 1, and >pageSize items", () => {
    function Probe({ list, size }) {
      const res = usePagination(list, size);
      return React.createElement(
        "pre",
        null,
        JSON.stringify({
          hasPaginatedItems: res.paginatedItems !== undefined,
          total: res.total,
          pageCount: res.pageCount,
          ids: res.pageItems.map((x) => x.id),
        })
      );
    }

    const parseProbe = (list, size) => {
      const html = renderToStaticMarkup(React.createElement(Probe, { list, size }));
      return JSON.parse(html.replace(/^<pre>|<\/pre>$/g, "").replace(/&quot;/g, '"'));
    };

    const page1 = parseProbe(
      Array.from({ length: 25 }, (_, i) => ({ id: i + 1 })),
      10
    );
    assert.equal(page1.hasPaginatedItems, false);
    assert.equal(page1.total, 25);
    assert.equal(page1.pageCount, 3);
    assert.deepEqual(page1.ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const single = parseProbe([{ id: 1 }], 10);
    assert.equal(single.total, 1);
    assert.equal(single.pageCount, 1);
    assert.deepEqual(single.ids, [1]);

    const empty = parseProbe(null, 10);
    assert.equal(empty.total, 0);
    assert.equal(empty.pageCount, 1);
    assert.deepEqual(empty.ids, []);
  });
});
