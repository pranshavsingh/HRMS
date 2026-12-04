import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db, closePool } from "../../src/db/index.js";
import redisService from "../../src/services/redis.service.js";
import attendanceRepository from "../../src/repositories/attendance.repository.js";
import accountsRepository from "../../src/repositories/accounts.repository.js";
import { attendanceService, shouldReplaceApprovalRecord } from "../../src/services/attendance.service.js";
import { siteService } from "../../src/services/site.service.js";

after(async () => {
  redisService.client?.disconnect();
  await closePool();
});

test("shouldReplaceApprovalRecord selects newer resubmission over older rejection, and never lets older pending override newer decision", () => {
  const rejectedOlder = {
    approval_id: 10,
    approval_status: "rejected",
    created_at: "2026-12-03T10:00:00.000Z",
    action_at: "2026-12-03T10:59:00.000Z",
  };
  const pendingNewer = {
    approval_id: 11,
    approval_status: "pending",
    created_at: "2026-12-03T11:05:00.000Z",
    action_at: null,
  };
  assert.equal(shouldReplaceApprovalRecord(rejectedOlder, pendingNewer), true);
  assert.equal(shouldReplaceApprovalRecord(pendingNewer, rejectedOlder), false);

  const pendingOlder = {
    approval_id: 5,
    approval_status: "pending",
    created_at: "2026-12-03T09:00:00.000Z",
    action_at: null,
  };
  const approvedNewer = {
    approval_id: 9,
    approval_status: "approved",
    created_at: "2026-12-03T10:00:00.000Z",
    action_at: "2026-12-03T10:15:00.000Z",
  };
  assert.equal(shouldReplaceApprovalRecord(approvedNewer, pendingOlder), false);
  assert.equal(shouldReplaceApprovalRecord(pendingOlder, approvedNewer), true);

  // Same batch: approved/rejected beats sibling closed row
  const closedSibling = {
    approval_id: 12,
    approval_status: "closed",
    created_at: "2026-12-03T10:00:00.000Z",
    action_at: "2026-12-03T10:15:00.000Z",
  };
  assert.equal(shouldReplaceApprovalRecord(closedSibling, approvedNewer), true);
  assert.equal(shouldReplaceApprovalRecord(approvedNewer, closedSibling), false);
});

test("approvals shows resubmitted pending request with can_approve=true and consistent summary counts", async () => {
  const original = {
    getSiteScope: siteService.getSiteScope,
    findApprovals: attendanceRepository.findApprovalsForReviewer,
  };

  try {
    siteService.getSiteScope = async () => ({ siteIds: null, unassigned: false });
    // SQL returns newest created_at first; historical rejected row is preserved
    attendanceRepository.findApprovalsForReviewer = async () => [
      {
        id: 22,
        role: "admin",
        status: "pending",
        comment: "[Regularization Request] forgot to punch out",
        created_at: "2026-12-04T05:40:00.000Z",
        approved_by_id: 1,
        attendance_id: 500,
        type: "out",
        action_at: null,
        tenant_id: 1,
        employee_id: 9,
        attendance_date: "2026-12-03",
        attendance_status: "pending",
        site_id: 1,
        punch_in_time: "2026-12-03T10:06:00.000Z",
        punch_out_time: "2026-12-03T12:30:00.000Z",
        punch_in_status: "approved",
        punch_out_status: "pending",
        punch_in_outside: 0,
        punch_out_outside: 0,
        employee_username: "santanu",
        employee_first_name: "Santanu",
        employee_last_name: "Ghosh",
        employee_email: "s@example.com",
        employee_role: "employee",
      },
      {
        id: 21,
        role: "admin",
        status: "rejected",
        comment: "Wrong time",
        created_at: "2026-12-03T12:35:00.000Z",
        approved_by_id: 1,
        attendance_id: 500,
        type: "out",
        action_at: "2026-12-04T05:29:00.000Z",
        tenant_id: 1,
        employee_id: 9,
        attendance_date: "2026-12-03",
        attendance_status: "pending",
        site_id: 1,
        punch_in_time: "2026-12-03T10:06:00.000Z",
        punch_out_time: "2026-12-03T12:30:00.000Z",
        punch_in_status: "approved",
        punch_out_status: "pending",
        punch_in_outside: 0,
        punch_out_outside: 0,
        employee_username: "santanu",
        employee_first_name: "Santanu",
        employee_last_name: "Ghosh",
        employee_email: "s@example.com",
        employee_role: "employee",
      },
    ];

    const res = await attendanceService.approvals(1, "admin", { page: 1, limit: 15 }, 1);
    assert.equal(res.records.length, 1);
    assert.equal(res.records[0].approval_id, 22);
    assert.equal(res.records[0].approval_status, "pending");
    assert.equal(res.records[0].can_approve, true);
    assert.equal(res.summary.pending_items, 1);
    assert.equal(res.summary.actionable_items, 1);
    assert.equal(res.summary.rejected_items, 0);
  } finally {
    siteService.getSiteScope = original.getSiteScope;
    attendanceRepository.findApprovalsForReviewer = original.findApprovals;
  }
});

test("regularizeAttendance allows resubmission after rejected punch-out, blocks rejected punch-in and duplicate pending", async () => {
  const original = {
    get: db.get,
    all: db.all,
    transaction: db.transaction,
    findById: attendanceRepository.findAttendanceById,
    findUserById: accountsRepository.findById,
    findProfileByUserId: accountsRepository.findProfileByUserId,
    hasPending: attendanceRepository.hasPendingApproval,
    updateAtt: attendanceRepository.updateAttendance,
    insertApp: attendanceRepository.insertApproval,
  };
  const insertedApprovals = [];
  let attRecord;
  let pendingFlag = false;

  try {
    db.transaction = async (work) => work({});
    db.get = async (sql) => {
      if (sql.includes("JOIN workforce_user_tenant")) return { id: 1, role: "manager" };
      if (sql.includes("accounts_user")) return { id: 9 };
      return null;
    };
    accountsRepository.findById = async () => ({ id: 9, role: "employee" });
    accountsRepository.findProfileByUserId = async () => ({ user_id: 9, manager_id: 1 });
    db.all = async (sql) => {
      if (sql.includes("accounts_user")) return [{ id: 1, role: "admin" }];
      return [];
    };
    attendanceRepository.findAttendanceById = async () => attRecord;
    attendanceRepository.hasPendingApproval = async () => pendingFlag;
    attendanceRepository.updateAttendance = async () => ({ changes: 1 });
    attendanceRepository.insertApproval = async (row) => {
      insertedApprovals.push(row);
      return insertedApprovals.length;
    };

    // 1. Rejected punch-out with approved punch-in -> allowed
    attRecord = {
      id: 601,
      user_id: 9,
      tenant_id: 1,
      work_date: "2026-12-03",
      punch_in_time: "2026-12-03T04:00:00.000Z",
      punch_out_time: null,
      punch_in_status: "approved",
      punch_out_status: "rejected",
      status: "rejected",
      punch_in_outside: 0,
    };
    pendingFlag = false;
    const ok = await attendanceService.regularizeAttendance(9, 601, "18:00", "Corrected time", 1);
    assert.equal(ok.status, "pending");
    assert.equal(insertedApprovals.length, 1);

    // 2. Duplicate active pending request -> blocked
    pendingFlag = true;
    await assert.rejects(
      attendanceService.regularizeAttendance(9, 601, "18:00", "Duplicate", 1),
      /pending regularization request already exists/i
    );

    // 3. Rejected punch-in -> blocked
    pendingFlag = false;
    attRecord = { ...attRecord, punch_in_status: "rejected", status: "rejected" };
    await assert.rejects(
      attendanceService.regularizeAttendance(9, 601, "18:00", "Should fail", 1),
      /rejected punch-in/i
    );
  } finally {
    db.get = original.get;
    db.all = original.all;
    db.transaction = original.transaction;
    attendanceRepository.findAttendanceById = original.findById;
    accountsRepository.findById = original.findUserById;
    accountsRepository.findProfileByUserId = original.findProfileByUserId;
    attendanceRepository.hasPendingApproval = original.hasPending;
    attendanceRepository.updateAttendance = original.updateAtt;
    attendanceRepository.insertApproval = original.insertApp;
  }
});
