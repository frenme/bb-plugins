import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  NEW_THREAD,
  expectThread,
  getActiveCall,
  leaveNewThread,
  setActiveCall,
  threadCreated,
} from "../src/active-call.ts";

const created = (threadId: string, projectId = "p1", isRoot = true) => ({ threadId, projectId, isRoot });

beforeEach(() => setActiveCall(null));

test("the created thread takes over a call started on the new-thread screen", () => {
  setActiveCall(NEW_THREAD);
  expectThread("p1");
  leaveNewThread();
  assert.equal(getActiveCall(), NEW_THREAD, "the call waits for its thread");
  threadCreated(created("t1"));
  assert.equal(getActiveCall(), "t1");
});

test("a thread from another project, or a child thread, does not take the call", () => {
  setActiveCall(NEW_THREAD);
  expectThread("p1");
  threadCreated(created("t2", "p2"));
  threadCreated(created("t3", "p1", false));
  assert.equal(getActiveCall(), NEW_THREAD);
});

test("leaving the new-thread screen before saying anything ends the call", () => {
  setActiveCall(NEW_THREAD);
  leaveNewThread();
  assert.equal(getActiveCall(), null);
});

test("a thread created without a pending phrase is ignored", () => {
  setActiveCall(NEW_THREAD);
  threadCreated(created("t1"));
  assert.equal(getActiveCall(), NEW_THREAD);
});

test("a call in a thread is not moved by new threads", () => {
  setActiveCall("existing");
  expectThread(null);
  threadCreated(created("t1"));
  assert.equal(getActiveCall(), "existing");
});
