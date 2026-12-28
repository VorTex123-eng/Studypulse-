/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { sha256Hex } from "./lib/sha256";
import { emailConfig, passwordResetEmail, sendEmail, verificationEmail } from "./lib/email";

const modules = import.meta.glob("./**/*.ts");
const ada = { guestId: "guest_ada_1234567890", guestToken: "ada-token-1234567890-abcdefghijklmnop" };
const tunde = { guestId: "guest_tunde_12345678", guestToken: "tunde-token-1234567890-abcdefghijklm" };

describe("StudyPulse Convex Phase 1", () => {
  test("sha256 matches known vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  test("guest identity, circle ownership, presence, messages and board", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });

    await expect(t.query(api.identity.me, { ...ada, guestToken: "wrong-token-1234567890-abcdefghijkl" }))
      .rejects.toThrow(/could not be verified/);

    const created = await t.mutation(api.circles.createCircle, {
      ...ada, code: "K7QX2M", course: "MTH 101", topic: "Integration",
      sharedTargetMinutes: 25, intensity: "steady",
    });
    expect(created.code).toBe("K7QX2M");

    await expect(t.query(api.circles.getCircle, { ...tunde, code: "K7QX2M" }))
      .rejects.toThrow(/Join this circle first/);

    await t.mutation(api.circles.joinCircle, { ...tunde, code: "K7QX2M" });
    await t.mutation(api.circles.heartbeat, {
      ...tunde, code: "K7QX2M", status: "studying", topic: "Integration", progress: 40, checkin: "Starting now",
    });
    await t.mutation(api.circles.sendMessage, { ...ada, code: "K7QX2M", kind: "encourage", text: "You have got this." });
    const resource = await t.mutation(api.board.addResource, {
      ...tunde, code: "K7QX2M", kind: "pitfall", title: "Forgetting plus C", topic: "Integration",
    });
    const mark = await t.mutation(api.board.markResource, { ...ada, resourceId: resource.id, kind: "helpful" });
    expect(mark.helpfulCount).toBe(1);

    const circle = await t.query(api.circles.getCircle, { ...ada, code: "K7QX2M" });
    expect(circle.members.map((member: any) => member.name).sort()).toEqual(["Ada", "Tunde"]);
    expect(circle.members.find((member: any) => member.name === "Tunde").progress).toBe(40);
    expect(circle.messages.some((message: any) => message.text === "You have got this.")).toBe(true);
    expect(circle.resources[0].helpfulCount).toBe(1);
  });


  test("joined guest is ready and encourage or nudge never removes members", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Guest student", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Guest student", isGuest: true });
    await t.mutation(api.circles.createCircle, {
      ...ada, code: "PRES12", course: "CHM101", topic: "Atomic Theory",
      sharedTargetMinutes: 25, intensity: "steady",
    });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "PRES12" });

    let circle = await t.query(api.circles.getCircle, { ...ada, code: "PRES12" });
    expect(circle.members).toHaveLength(2);
    const guest = circle.members.find((member: any) => !member.isAdmin);
    expect(guest.status).toBe("ready");

    // Simulate a stale stored idle status with a fresh lastSeenAt.
    await t.run(async (ctx: any) => {
      const rows = await ctx.db.query("presence").collect();
      for (const row of rows) await ctx.db.patch(row._id, { status: "idle", lastSeenAt: Date.now() });
    });
    circle = await t.query(api.circles.getCircle, { ...ada, code: "PRES12" });
    expect(circle.members.every((member: any) => member.status === "ready")).toBe(true);

    await t.mutation(api.circles.sendMessage, {
      ...ada, code: "PRES12", kind: "encourage",
      text: "Guest student, keep going. You are close.", targetUserId: guest.id,
    });
    await t.mutation(api.circles.sendMessage, {
      ...ada, code: "PRES12", kind: "nudge",
      text: "Guest student, still with us? Start when ready.", targetUserId: guest.id,
    });
    await t.mutation(api.circles.sendMessage, {
      ...tunde, code: "PRES12", kind: "chat", text: "Still here.",
    });

    circle = await t.query(api.circles.getCircle, { ...ada, code: "PRES12" });
    expect(circle.members).toHaveLength(2);
    expect(circle.members.map((member: any) => member.id)).toContain(guest.id);
    const guestView = await t.query(api.circles.getCircle, { ...tunde, code: "PRES12" });
    expect(guestView.members).toHaveLength(2);
    expect(guestView.notifications.some((n: any) => n.kind === "encourage")).toBe(true);
    expect(guestView.notifications.some((n: any) => n.kind === "nudge")).toBe(true);
  });

  test("diagnostic, material metadata, idempotent session and progress", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", email: "ada@example.com", isGuest: false });
    const saved = await t.mutation(api.study.saveDiagnostic, {
      ...ada,
      course: "MTH 101", topic: "Integration by Parts", customTopic: "", style: "worked-example",
      confidence: 2, energy: 2, sleep: 5, stress: 4, timeAvailable: 30, calendar: "Lectures till 4pm",
      answers: { "0": 1, "1": 0 }, scoreBefore: 33,
      plan: {
        minutes: 20, intensity: "light", gapFocus: "foundations",
        recovery: { minutes: 10, suggestion: "Take a break." },
        why: ["Your energy is low, so this session is shorter."],
        topic: "Integration by Parts", style: "worked-example", difficultyStart: 1, burnoutRisk: "elevated",
      },
      material: {
        name: "notes.txt", source: "upload", wordCount: 120, charCount: 800,
        contentHash: sha256Hex("integration notes"),
      },
    });
    expect(saved.diagnosticId).toBeTruthy();
    expect(saved.materialId).toBeTruthy();

    const sessionArgs = {
      ...ada, clientSessionId: "sess-test-1", course: "MTH 101", topic: "Integration by Parts",
      minutes: 20, correct: 3, answered: 4, score: 75, energy: 2, stress: 4,
      fuzzy: "Choosing u", reflection: "Examples helped", completedAt: Date.now(),
    };
    const first = await t.mutation(api.study.completeSession, sessionArgs);
    const duplicate = await t.mutation(api.study.completeSession, sessionArgs);
    expect(first.duplicate).toBe(false);
    expect(duplicate.duplicate).toBe(true);

    const state = await t.query(api.study.getMyState, ada);
    expect(state.diagnostic.course).toBe("MTH 101");
    expect(state.materials[0].wordCount).toBe(120);
    expect(state.sessions).toHaveLength(1);
    expect(state.progress.totalSessions).toBe(1);
    expect(state.progress.totalMinutes).toBe(20);
  });

  test("circle completeness admin notifications activity safety", async () => {
    const t=convexTest(schema,modules);
    await t.mutation(api.identity.ensureGuest,{...ada,name:"Ada",isGuest:true});
    await t.mutation(api.identity.ensureGuest,{...tunde,name:"Tunde",isGuest:true});
    await t.mutation(api.circles.createCircle,{...ada,code:"PACK12",course:"PHY 101",topic:"Motion",sharedTargetMinutes:30,intensity:"steady",name:"PHY Circle",capacity:2});
    await t.mutation(api.circles.joinCircle,{...tunde,code:"PACK12"});
    let circle=await t.query(api.circles.getCircle,{...ada,code:"PACK12"});
    const tundeId=circle.members.find((m:any)=>m.name==="Tunde").id;
    expect(circle.circle.name).toBe("PHY Circle"); expect(circle.me.isAdmin).toBe(true);
    await expect(t.mutation(api.circles.updateCircleSettings,{...tunde,code:"PACK12",name:"No"})).rejects.toThrow(/Only the circle admin/);
    await t.mutation(api.circles.updateCircleSettings,{...ada,code:"PACK12",name:"Physics Circle",pinnedAnnouncement:"Start at 7",sharedTargetMinutes:40});
    await t.mutation(api.circles.sendMessage,{...ada,code:"PACK12",kind:"nudge",text:"Ada nudged you to start",targetUserId:tundeId});
    circle=await t.query(api.circles.getCircle,{...tunde,code:"PACK12"});
    expect(circle.notifications[0].kind).toBe("nudge"); expect(circle.circle.pinnedAnnouncement).toBe("Start at 7");
    const nudgeId=circle.notifications[0].id;
    await expect(t.mutation(api.circles.markNotificationRead,{...ada,code:"PACK12",notificationId:nudgeId})).rejects.toThrow(/Notification not found/);
    await t.mutation(api.circles.markNotificationRead,{...tunde,code:"PACK12",notificationId:nudgeId});
    circle=await t.query(api.circles.getCircle,{...tunde,code:"PACK12"});
    expect(circle.notifications.find((n:any)=>n.id===nudgeId).readAt).toBeTruthy();
    await t.mutation(api.circles.setMuted,{...tunde,code:"PACK12",muted:true});
    await t.mutation(api.circles.sendMessage,{...ada,code:"PACK12",kind:"encourage",text:"Keep going",targetUserId:tundeId});
    circle=await t.query(api.circles.getCircle,{...tunde,code:"PACK12"}); expect(circle.notifications).toHaveLength(1);
    const act=circle.activity[0]; await t.mutation(api.circles.react,{...tunde,code:"PACK12",targetType:"activity",targetId:act.id,emoji:"🔥"});
    await t.mutation(api.circles.startTogether,{...ada,code:"PACK12",delaySeconds:10});
    await t.mutation(api.circles.reportMember,{...tunde,code:"PACK12",targetUserId:circle.circle.ownerId,reason:"Test"});
    await t.mutation(api.circles.blockMember,{...tunde,code:"PACK12",targetUserId:circle.circle.ownerId,blocked:true});
    circle=await t.query(api.circles.getCircle,{...tunde,code:"PACK12"}); expect(circle.members.map((m:any)=>m.name)).toEqual(["Tunde"]);
    await t.mutation(api.circles.transferAdmin,{...ada,code:"PACK12",targetUserId:tundeId});
    circle=await t.query(api.circles.getCircle,{...ada,code:"PACK12"}); expect(circle.me.isAdmin).toBe(false);
    await t.mutation(api.circles.resetCode,{...tunde,code:"PACK12",newCode:"PACK34"});
    await t.mutation(api.circles.leaveCircle,{...ada,code:"PACK34"});
    await t.mutation(api.circles.deleteCircle,{...tunde,code:"PACK34"});
    await expect(t.query(api.circles.getCircle,{...ada,code:"PACK34"})).rejects.toThrow(/Join this circle first/);
  });

  test("circle lifecycle admin countdown finish end delete and stale heartbeat", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.circles.createCircle, {
      ...ada, code: "LIFE12", course: "CHM101", topic: "Atomic Theory",
      sharedTargetMinutes: 25, intensity: "steady", name: "CHM101 Circle", capacity: 12,
    });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "LIFE12" });

    await expect(t.mutation(api.circles.startTogether, { ...tunde, code: "LIFE12", delaySeconds: 10 }))
      .rejects.toThrow(/Only the circle admin/);
    const started = await t.mutation(api.circles.startTogether, { ...ada, code: "LIFE12", delaySeconds: 10 });
    expect(started.circleSessionState).toBe("countdown");
    let circle = await t.query(api.circles.getCircle, { ...tunde, code: "LIFE12" });
    expect(circle.circle.circleSessionState).toBe("countdown");
    expect(circle.notifications[0].kind).toBe("start-together");
    expect(circle.messages.some((m: any) => m.text.includes("starting the circle session in 10 seconds"))).toBe(true);

    await expect(t.mutation(api.circles.cancelStartTogether, { ...tunde, code: "LIFE12" }))
      .rejects.toThrow(/Only the circle admin/);
    await t.mutation(api.circles.cancelStartTogether, { ...ada, code: "LIFE12" });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "LIFE12" });
    expect(circle.circle.circleSessionState).toBe("idle");
    expect(circle.notifications[0].kind).toBe("start-cancelled");

    await t.mutation(api.circles.updateCircleSettings, {
      ...ada, code: "LIFE12", name: "Chemistry Circle", course: "CHM 101", topic: "Periodicity",
      sharedTargetMinutes: 35, intensity: "deep", capacity: 20, pinnedAnnouncement: "Phones silent",
    });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "LIFE12" });
    expect(circle.circle).toMatchObject({
      name: "Chemistry Circle", course: "CHM 101", topic: "Periodicity",
      sharedTargetMinutes: 35, intensity: "deep", capacity: 20, pinnedAnnouncement: "Phones silent",
    });

    await t.mutation(api.circles.startTogether, { ...ada, code: "LIFE12", delaySeconds: 5 });
    await t.mutation(api.circles.heartbeat, { ...ada, code: "LIFE12", status: "focusing", topic: "Periodicity", progress: 20, checkin: "" });
    await t.mutation(api.circles.heartbeat, { ...tunde, code: "LIFE12", status: "focusing", topic: "Periodicity", progress: 10, checkin: "" });
    const finished = await t.mutation(api.study.completeSession, {
      ...tunde, code: "LIFE12", clientSessionId: "life-tunde-1", course: "CHM 101", topic: "Periodicity",
      minutes: 10, correct: 2, answered: 3, score: 67, energy: 3, stress: 2,
      fuzzy: "Shielding", reflection: "Clearer", completedAt: Date.now(),
    });
    expect(finished.circleSessionEnded).toBe(false);
    circle = await t.query(api.circles.getCircle, { ...ada, code: "LIFE12" });
    expect(circle.members.find((m: any) => m.name === "Tunde").status).toBe("finished");
    expect(circle.notifications[0].kind).toBe("session-finished");
    expect(circle.notifications[0].text).toContain("Tunde finished their session");
    expect(finished.allFinished).toBe(false);
    const adaNotesAfterFinish = circle.notifications.length;
    const duplicateFinish = await t.mutation(api.study.completeSession, {
      ...tunde, code: "LIFE12", clientSessionId: "life-tunde-1", course: "CHM 101", topic: "Periodicity",
      minutes: 10, correct: 2, answered: 3, score: 67, energy: 3, stress: 2,
      fuzzy: "Shielding", reflection: "Clearer", completedAt: Date.now(),
    });
    expect(duplicateFinish.duplicate).toBe(true);
    expect(duplicateFinish.progress.totalSessions).toBe(1);
    circle = await t.query(api.circles.getCircle, { ...ada, code: "LIFE12" });
    expect(circle.notifications).toHaveLength(adaNotesAfterFinish);
    const adaFinished = await t.mutation(api.study.completeSession, {
      ...ada, code: "LIFE12", clientSessionId: "life-ada-1", course: "CHM 101", topic: "Periodicity",
      minutes: 20, correct: 4, answered: 5, score: 80, energy: 5, stress: 1,
      fuzzy: "", reflection: "Radius falls across a period", completedAt: Date.now(),
    });
    expect(adaFinished.allFinished).toBe(true);
    expect(adaFinished.circleSessionEnded).toBe(false);
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "LIFE12" });
    expect(circle.members.every((m: any) => m.status === "finished" && m.progress === 100)).toBe(true);
    expect(circle.notifications[0].kind).toBe("session-finished");
    expect(circle.notifications[0].text).toContain("Ada finished their session");

    await expect(t.mutation(api.circles.endCircleSession, { ...tunde, code: "LIFE12" }))
      .rejects.toThrow(/Only the circle admin/);
    const ended = await t.mutation(api.circles.endCircleSession, { ...ada, code: "LIFE12" });
    expect(ended.ended).toBe(true);
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "LIFE12" });
    expect(circle.circle.circleSessionState).toBe("idle");
    expect(circle.circle.startTogetherAt).toBeNull();
    expect(circle.members.every((m: any) => m.status === "ready" && m.progress === 0)).toBe(true);
    expect(circle.notifications[0].kind).toBe("session-ended");

    await t.mutation(api.circles.resetCode, { ...ada, code: "LIFE12", newCode: "LIFE34" });
    const heartbeat = await t.mutation(api.circles.heartbeat, {
      ...tunde, code: "LIFE12", status: "ready", topic: "Periodicity", progress: 0, checkin: "",
    });
    expect(heartbeat).toMatchObject({ stale: false, code: "LIFE34" });
    await expect(t.mutation(api.circles.joinCircle, { ...tunde, code: "LIFE12" }))
      .rejects.toThrow(/not found/);

    await t.mutation(api.circles.leaveCircle, { ...tunde, code: "LIFE34" });
    const stale = await t.mutation(api.circles.heartbeat, {
      ...tunde, code: "LIFE34", status: "ready", topic: "Periodicity", progress: 0, checkin: "",
    });
    expect(stale).toEqual({ stale: true, reason: "not-a-member" });

    await t.mutation(api.circles.joinCircle, { ...tunde, code: "LIFE34" });
    await t.mutation(api.circles.deleteCircle, { ...ada, code: "LIFE34" });
    const deletedLife = await t.query(api.circles.getCircle, { ...tunde, code: "LIFE34" });
    expect(deletedLife.deleted).toBe(true);
    expect(deletedLife.notifications[0].kind).toBe("circle-deleted");
    const deletedHeartbeat = await t.mutation(api.circles.heartbeat, {
      ...tunde, code: "LIFE34", status: "ready", topic: "Periodicity", progress: 0, checkin: "",
    });
    expect(deletedHeartbeat.stale).toBe(true);
  });
  test("circle session personal setup shared material and membership notifications", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.circles.createCircle, { ...ada, code: "ROOM12", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "ROOM12" });
    let circle = await t.query(api.circles.getCircle, { ...ada, code: "ROOM12" });
    expect(circle.notifications[0].kind).toBe("member-joined");
    expect(circle.circle.sharedMaterialText).toBe("");

    await t.mutation(api.circles.updateMyCircleSetup, { ...tunde, code: "ROOM12", minutes: 15, energy: 2, intensity: "gentle", materialChoice: "admin" });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "ROOM12" });
    expect(circle.me.setup.materialChoice).toBe("admin");
    expect(circle.circle.sharedMaterialState).toBe("never");
    await expect(t.mutation(api.circles.updateCircleSettings, { ...tunde, code: "ROOM12", shareMaterial: true, sharedMaterialText: "x".repeat(200) }))
      .rejects.toThrow(/Only the circle admin/);
    const material = "Atomic radius decreases across a period because effective nuclear charge rises while shielding changes slowly. ".repeat(4);
    await t.mutation(api.circles.updateCircleSettings, { ...ada, code: "ROOM12", shareMaterial: true, sharedMaterialText: material, sharedMaterialName: "Periodicity notes" });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "ROOM12" });
    expect(circle.circle.sharedMaterialText).toContain("Atomic radius");
    expect(circle.circle.sharedMaterialName).toBe("Periodicity notes");
    expect(circle.circle.sharedMaterialState).toBe("shared");
    expect(circle.notifications[0].kind).toBe("material-shared");

    await t.mutation(api.circles.updateMyCircleSetup, { ...ada, code: "ROOM12", minutes: 40, energy: 5, intensity: "deep", materialChoice: "mine" });
    await t.mutation(api.circles.updateMyCircleSetup, { ...tunde, code: "ROOM12", minutes: 15, energy: 2, intensity: "gentle", materialChoice: "admin" });
    circle = await t.query(api.circles.getCircle, { ...ada, code: "ROOM12" });
    expect(circle.me.setup).toMatchObject({ minutes: 40, energy: 5, intensity: "deep", materialChoice: "mine" });
    expect(circle.members.find((m: any) => m.name === "Tunde").setup).toMatchObject({ minutes: 15, energy: 2, intensity: "gentle", materialChoice: "admin" });

    await t.mutation(api.circles.updateCircleSettings, { ...ada, code: "ROOM12", shareMaterial: false });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "ROOM12" });
    expect(circle.circle.sharedMaterialText).toBe("");
    expect(circle.circle.sharedMaterialState).toBe("off");
    expect(circle.me.setup.materialChoice).toBe("admin");

    await t.mutation(api.circles.leaveCircle, { ...tunde, code: "ROOM12" });
    circle = await t.query(api.circles.getCircle, { ...ada, code: "ROOM12" });
    expect(circle.notifications[0].kind).toBe("member-left");
    expect(circle.members.map((m: any) => m.name)).toEqual(["Ada"]);

    await t.mutation(api.circles.joinCircle, { ...tunde, code: "ROOM12" });
    await t.mutation(api.circles.deleteCircle, { ...ada, code: "ROOM12" });
    const deleted = await t.query(api.circles.getCircle, { ...tunde, code: "ROOM12" });
    expect(deleted.deleted).toBe(true);
    expect(deleted.notifications[0].kind).toBe("circle-deleted");
    expect(deleted.circle.sharedMaterialText).toBe("");
  });


  test("real account upgrade preserves identity, login second device, logout and reset", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.circles.createCircle, {
      ...ada, code: "ACCT12", course: "CHM101", topic: "Periodicity",
      sharedTargetMinutes: 25, intensity: "steady",
    });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "ACCT12" });
    await t.mutation(api.study.saveDiagnostic, {
      ...ada, course: "CHM101", topic: "Periodicity", customTopic: "", style: "worked-example",
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: "",
      answers: {}, scoreBefore: 50,
      plan: {
        minutes: 25, intensity: "steady", gapFocus: "weak parts", recovery: null,
        why: ["Fits today."], topic: "Periodicity", style: "worked-example",
        difficultyStart: 1, burnoutRisk: "low",
      },
      material: { name: "notes.txt", source: "upload", wordCount: 120, charCount: 800, contentHash: sha256Hex("periodicity notes") },
    });
    await t.mutation(api.study.completeSession, {
      ...ada, code: "ACCT12", clientSessionId: "acct-1", course: "CHM101", topic: "Periodicity",
      minutes: 20, correct: 3, answered: 4, score: 75, energy: 3, stress: 2,
      fuzzy: "", reflection: "Clearer", completedAt: Date.now(),
    });
    const guestState = await t.query(api.study.getMyState, ada);
    const guestUserId = guestState.user.id;

    await expect(t.action(api.accounts.signUp, {
      ...ada, name: "Ada", email: "ada@example.com", password: "short",
    })).rejects.toThrow(/at least 10/);

    const signedUp = await t.action(api.accounts.signUp, {
      ...ada, name: "Ada", email: "Ada@Example.com", password: "CircleFocus!42", materialSync: true,
    });
    expect(signedUp.user.id).toBe(guestUserId);
    expect(signedUp.user.account).toBe(true);
    expect(signedUp.user.isGuest).toBe(false);
    expect(signedUp.upgraded).toBe(true);
    expect(signedUp.preserved).toMatchObject({ diagnostic: true, circles: 1, sessions: 1, totalMinutes: 20 });
    expect(signedUp.sessionToken).toMatch(/^[a-f0-9]{64}$/);

    // Guest credential is revoked after upgrade.
    await expect(t.query(api.study.getMyState, ada)).rejects.toThrow(/could not be verified|Sign in/);
    await expect(t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true }))
      .rejects.toThrow(/Sign in to your account/);

    // Duplicate email cannot take the account, even from another guest.
    await expect(t.action(api.accounts.signUp, {
      ...tunde, name: "Other", email: "ada@example.com", password: "DifferentFocus!42",
    })).rejects.toThrow(/already exists/);

    // Wrong password and unknown email share one message.
    await expect(t.action(api.accounts.logIn, { email: "ada@example.com", password: "WrongFocus!42" }))
      .rejects.toThrow(/Email or password is incorrect/);
    await expect(t.action(api.accounts.logIn, { email: "nobody@example.com", password: "WrongFocus!42" }))
      .rejects.toThrow(/Email or password is incorrect/);

    // Second device: fresh login restores diagnostic, circle and progress.
    const second = await t.action(api.accounts.logIn, { email: "ada@example.com", password: "CircleFocus!42" });
    const secondState = await t.query(api.study.getMyState, { sessionToken: second.sessionToken });
    expect(secondState.user.id).toBe(guestUserId);
    expect(secondState.diagnostic.course).toBe("CHM101");
    expect(secondState.circles.map((c: any) => c.code)).toEqual(["ACCT12"]);
    expect(secondState.progress.totalSessions).toBe(1);
    const circle = await t.query(api.circles.getCircle, { sessionToken: second.sessionToken, code: "ACCT12" });
    expect(circle.members).toHaveLength(2);

    // Material text syncs only because the account opted in.
    await t.mutation(api.study.syncMaterialText, {
      sessionToken: second.sessionToken, name: "notes.txt", source: "upload",
      text: "Atomic radius decreases across a period.", contentHash: sha256Hex("Atomic radius decreases across a period."),
      wordCount: 6, charCount: 40,
    });
    const withMaterial = await t.query(api.study.getMyState, { sessionToken: signedUp.sessionToken });
    expect(withMaterial.materials[0].text).toContain("Atomic radius");

    // Logout revokes only that session.
    await t.mutation(api.accounts.logout, { sessionToken: second.sessionToken });
    await expect(t.query(api.study.getMyState, { sessionToken: second.sessionToken }))
      .rejects.toThrow(/session has expired/);
    await expect(t.query(api.study.getMyState, { sessionToken: signedUp.sessionToken })).resolves.toBeTruthy();

    // Reset request is honest when no email provider is configured.
    const resetRequest = await t.action(api.accounts.requestPasswordReset, { email: "ada@example.com" });
    expect(resetRequest.emailConfigured).toBe(false);
    expect(resetRequest.message).toContain("no email was sent");

    // Expired reset token cannot be used; a fresh one can, once.
    const expiredToken = "a".repeat(64);
    await t.run(async (ctx: any) => {
      await ctx.db.insert("passwordResets", {
        userId: guestUserId, tokenHash: sha256Hex(`studypulse-reset-v1:${expiredToken}`),
        createdAt: Date.now() - 60_000, expiresAt: Date.now() - 1000,
      });
    });
    await expect(t.action(api.accounts.resetPassword, { token: expiredToken, password: "NewFocus!4242" }))
      .rejects.toThrow(/invalid or has expired/);
    const freshToken = "b".repeat(64);
    await t.run(async (ctx: any) => {
      await ctx.db.insert("passwordResets", {
        userId: guestUserId, tokenHash: sha256Hex(`studypulse-reset-v1:${freshToken}`),
        createdAt: Date.now(), expiresAt: Date.now() + 30 * 60 * 1000,
      });
    });
    const reset = await t.action(api.accounts.resetPassword, { token: freshToken, password: "NewFocus!4242" });
    expect(reset.user.id).toBe(guestUserId);
    await expect(t.action(api.accounts.resetPassword, { token: freshToken, password: "NewFocus!4242" }))
      .rejects.toThrow(/invalid or has expired/);
    // Old sessions were revoked by the reset.
    await expect(t.query(api.study.getMyState, { sessionToken: signedUp.sessionToken }))
      .rejects.toThrow(/session has expired/);
    const relogin = await t.action(api.accounts.logIn, { email: "ada@example.com", password: "NewFocus!4242" });
    expect(relogin.user.id).toBe(guestUserId);

    // Password is never stored in plaintext.
    await t.run(async (ctx: any) => {
      const user = await ctx.db.get(guestUserId);
      expect(user.passwordHash).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.stringify(user)).not.toContain("NewFocus!4242");
      const sessions = await ctx.db.query("authSessions").collect();
      expect(JSON.stringify(sessions)).not.toContain(relogin.sessionToken);
    });
  });

  test("login rate limit locks after repeated failures", async () => {
    const t = convexTest(schema, modules);
    await t.action(api.accounts.signUp, {
      ...ada, name: "Ada", email: "ada@example.com", password: "CircleFocus!42",
    });
    for (let i = 0; i < 5; i++) {
      await expect(t.action(api.accounts.logIn, { email: "ada@example.com", password: "WrongFocus!42" }))
        .rejects.toThrow(/incorrect/);
    }
    await expect(t.action(api.accounts.logIn, { email: "ada@example.com", password: "CircleFocus!42" }))
      .rejects.toThrow(/Too many attempts/);
  });

  test("email provider abstraction supports Resend and Brevo with plain templates", async () => {
    expect(emailConfig({})).toBeNull();
    expect(emailConfig({ RESEND_API_KEY: "test-key" })).toBeNull();
    const resend = emailConfig({
      RESEND_API_KEY: "test-resend-key",
      STUDYPULSE_EMAIL_FROM: "StudyPulse <hello@example.com>",
    });
    expect(resend?.provider).toBe("resend");
    const brevo = emailConfig({
      BREVO_API_KEY: "test-brevo-key",
      STUDYPULSE_EMAIL_FROM: "hello@example.com",
      STUDYPULSE_APP_URL: "https://studypulse-khaki.vercel.app/",
    });
    expect(brevo?.provider).toBe("brevo");
    expect(brevo?.appUrl).toBe("https://studypulse-khaki.vercel.app");
    // Explicit provider wins when both keys exist.
    expect(emailConfig({
      STUDYPULSE_EMAIL_PROVIDER: "brevo",
      RESEND_API_KEY: "test-resend-key",
      BREVO_API_KEY: "test-brevo-key",
      STUDYPULSE_EMAIL_FROM: "hello@example.com",
    })?.provider).toBe("brevo");

    const calls: any[] = [];
    const mockFetch = async (url: string, init: any) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return { ok: true, status: 200 };
    };
    const verifyLink = "https://studypulse-khaki.vercel.app/account.html?mode=verify&verifyToken=" + "c".repeat(64);
    await sendEmail(resend!, {
      toEmail: "ada@example.com", toName: "Ada Lovelace",
      ...verificationEmail("Ada Lovelace", verifyLink),
    }, mockFetch);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].body.from).toBe("StudyPulse <hello@example.com>");
    expect(calls[0].body.to).toEqual(["ada@example.com"]);
    expect(calls[0].body.text).toContain(verifyLink);
    expect(calls[0].body.text).not.toContain("\u2014");

    const resetLink = "https://studypulse-khaki.vercel.app/account.html?mode=reset&resetToken=" + "d".repeat(64);
    await sendEmail(brevo!, {
      toEmail: "ada@example.com", toName: "Ada Lovelace",
      ...passwordResetEmail("Ada Lovelace", resetLink),
    }, mockFetch);
    expect(calls[1].url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(calls[1].body.sender).toEqual({ name: "StudyPulse", email: "hello@example.com" });
    expect(calls[1].body.to).toEqual([{ email: "ada@example.com", name: "Ada Lovelace" }]);
    expect(calls[1].body.textContent).toContain(resetLink);
    expect(calls[1].body.textContent).not.toContain("\u2014");

    await expect(sendEmail(resend!, {
      toEmail: "ada@example.com", ...verificationEmail("Ada", verifyLink),
    }, async () => ({ ok: false, status: 422 }))).rejects.toThrow(/status 422/);
  });

  test("email verification is honest without provider, single use, and never locks out", async () => {
    const t = convexTest(schema, modules);
    const signedUp = await t.action(api.accounts.signUp, {
      ...ada, name: "Ada", email: "ada@example.com", password: "CircleFocus!42",
    });
    // No provider in the test env: signup still works, says no email
    // was sent, and the account can sign in while unverified.
    expect(signedUp.user.emailVerified).toBe(false);
    expect(signedUp.verificationEmail.configured).toBe(false);
    expect(signedUp.verificationEmail.sent).toBe(false);
    expect(signedUp.verificationEmail.message).toContain("no confirmation email was sent");
    const login = await t.action(api.accounts.logIn, { email: "ada@example.com", password: "CircleFocus!42" });
    expect(login.user.emailVerified).toBe(false);

    const resend = await t.action(api.accounts.resendVerificationEmail, {
      sessionToken: signedUp.sessionToken,
    });
    expect(resend.configured).toBe(false);
    expect(resend.sent).toBe(false);
    await t.run(async (ctx: any) => {
      expect(await ctx.db.query("emailVerifications").collect()).toHaveLength(0);
    });

    // A fresh token verifies once; the same link cannot be reused.
    const token = "e".repeat(64);
    await t.run(async (ctx: any) => {
      await ctx.db.insert("emailVerifications", {
        userId: signedUp.user.id, email: "ada@example.com",
        tokenHash: sha256Hex(`studypulse-verify-v1:${token}`),
        createdAt: Date.now(), expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      });
      const rows = await ctx.db.query("emailVerifications").collect();
      expect(JSON.stringify(rows)).not.toContain(token);
    });
    const verified = await t.action(api.accounts.verifyEmail, { token });
    expect(verified.verified).toBe(true);
    expect(verified.user.emailVerified).toBe(true);
    await expect(t.action(api.accounts.verifyEmail, { token }))
      .rejects.toThrow(/invalid or has expired/);
    const state = await t.query(api.study.getMyState, { sessionToken: signedUp.sessionToken });
    expect(state.user.emailVerified).toBe(true);
    const resendAfter = await t.action(api.accounts.resendVerificationEmail, {
      sessionToken: signedUp.sessionToken,
    });
    expect(resendAfter.alreadyVerified).toBe(true);
    expect(resendAfter.sent).toBe(false);
  });

  test("mock provider sends verification and reset, cooldown and expiry hold", async () => {
    const t = convexTest(schema, modules);
    const sent: any[] = [];
    const oldEnv = { ...process.env };
    const oldFetch = globalThis.fetch;
    process.env.STUDYPULSE_EMAIL_PROVIDER = "resend";
    process.env.RESEND_API_KEY = "test-resend-key";
    process.env.STUDYPULSE_EMAIL_FROM = "StudyPulse <hello@example.com>";
    process.env.STUDYPULSE_APP_URL = "https://studypulse-khaki.vercel.app";
    globalThis.fetch = (async (url: string, init: any) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return { ok: true, status: 200 };
    }) as any;
    try {
      const signedUp = await t.action(api.accounts.signUp, {
        ...ada, name: "Ada", email: "ada@example.com", password: "CircleFocus!42",
      });
      expect(signedUp.verificationEmail.configured).toBe(true);
      expect(signedUp.verificationEmail.sent).toBe(true);
      expect(sent).toHaveLength(1);
      expect(sent[0].body.subject).toBe("Confirm your StudyPulse email");
      const verifyToken = sent[0].body.text.match(/verifyToken=([a-f0-9]{64})/)[1];

      // Immediate resend hits the 60 second cooldown and sends nothing.
      const cooldown = await t.action(api.accounts.resendVerificationEmail, {
        sessionToken: signedUp.sessionToken,
      });
      expect(cooldown.sent).toBe(false);
      expect(cooldown.cooldownSeconds).toBeGreaterThan(0);
      expect(sent).toHaveLength(1);

      // Expired token cannot verify.
      const expiredToken = "f".repeat(64);
      await t.run(async (ctx: any) => {
        await ctx.db.insert("emailVerifications", {
          userId: signedUp.user.id, email: "ada@example.com",
          tokenHash: sha256Hex(`studypulse-verify-v1:${expiredToken}`),
          createdAt: Date.now() - 25 * 60 * 60 * 1000, expiresAt: Date.now() - 1000,
        });
      });
      await expect(t.action(api.accounts.verifyEmail, { token: expiredToken }))
        .rejects.toThrow(/invalid or has expired/);

      // The emailed token verifies, once.
      const verified = await t.action(api.accounts.verifyEmail, { token: verifyToken });
      expect(verified.user.emailVerified).toBe(true);
      await expect(t.action(api.accounts.verifyEmail, { token: verifyToken }))
        .rejects.toThrow(/invalid or has expired/);

      // Reset goes through the same provider and lands on account.html.
      const resetRequest = await t.action(api.accounts.requestPasswordReset, { email: "ada@example.com" });
      expect(resetRequest.emailConfigured).toBe(true);
      expect(sent).toHaveLength(2);
      expect(sent[1].body.subject).toBe("Reset your StudyPulse password");
      expect(sent[1].body.text).toContain("/account.html?mode=reset&resetToken=");
      const resetToken = sent[1].body.text.match(/resetToken=([a-f0-9]{64})/)[1];
      const reset = await t.action(api.accounts.resetPassword, { token: resetToken, password: "NewFocus!4242" });
      expect(reset.user.emailVerified).toBe(true);
      await expect(t.action(api.accounts.resetPassword, { token: resetToken, password: "NewFocus!4242" }))
        .rejects.toThrow(/invalid or has expired/);
    } finally {
      globalThis.fetch = oldFetch;
      for (const key of ["STUDYPULSE_EMAIL_PROVIDER", "RESEND_API_KEY", "STUDYPULSE_EMAIL_FROM", "STUDYPULSE_APP_URL"]) {
        if (oldEnv[key] === undefined) delete process.env[key];
        else process.env[key] = oldEnv[key];
      }
    }
  });

  test("validation rejects bad codes and impossible scores", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await expect(t.mutation(api.circles.joinCircle, { ...ada, code: "NO" }))
      .rejects.toThrow(/6 characters/);
    await expect(t.mutation(api.study.completeSession, {
      ...ada, clientSessionId: "bad", course: "", topic: "", minutes: 10,
      correct: 5, answered: 2, energy: 3, stress: 3, fuzzy: "", reflection: "", completedAt: Date.now(),
    })).rejects.toThrow(/cannot exceed/);
  });

  test("diagnostic report persists and settings save keeps shared copy", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    const questions = Array.from({ length: 10 }, (_, i) => ({
      q: `Question ${i + 1} about periodicity?`,
      options: ["A", "B", "C", "D"],
      answer: i % 4,
      why: "From the material.",
      focus: i < 3 ? "Atomic radius" : "Shielding",
    }));
    const saved = await t.mutation(api.study.saveDiagnostic, {
      ...ada,
      course: "CHM101", topic: "Periodicity", customTopic: "", style: "worked-example",
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: "",
      // First three (Atomic radius) wrong, the rest right: the
      // report below must agree with these answers exactly.
      answers: Object.fromEntries(questions.map((q, i) => [String(i), i < 3 ? (q.answer + 1) % 4 : q.answer])),
      scoreBefore: 70,
      aiQuestions: questions,
      diagReport: {
        total: 10, correct: 7, score: 70,
        weakTopics: ["Atomic radius"], strongTopics: ["Shielding"],
        recommendation: "standard", advice: "Standard session.",
      },
      diagSubmittedAt: Date.now(),
      intensityChoice: "deep",
      material: {
        name: "notes.txt", source: "paste", wordCount: 120, charCount: 800,
        contentHash: sha256Hex("periodicity report notes"),
      },
    });
    expect(saved.savedAt).toBeGreaterThan(0);
    const state = await t.query(api.study.getMyState, ada);
    expect(state.diagnostic.aiQuestions).toHaveLength(10);
    expect(state.diagnostic.diagReport.weakTopics).toEqual(["Atomic radius"]);
    expect(state.diagnostic.intensityChoice).toBe("deep");
    expect(state.diagnostic.savedAt).toBe(saved.savedAt);

    // Settings save without material text keeps the shared copy, even
    // when shareMaterial is true. Only explicit text replaces it.
    await t.mutation(api.circles.createCircle, { ...ada, code: "KEEP12", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "KEEP12" });
    await t.mutation(api.circles.updateMyCircleSetup, { ...tunde, code: "KEEP12", minutes: 25, energy: 3, intensity: "steady", materialChoice: "admin" });
    const oldMaterial = "Atomic radius decreases across a period because effective nuclear charge rises. ".repeat(3);
    await t.mutation(api.circles.updateCircleSettings, { ...ada, code: "KEEP12", shareMaterial: true, sharedMaterialText: oldMaterial, sharedMaterialName: "Old notes" });
    await t.mutation(api.circles.updateCircleSettings, { ...ada, code: "KEEP12", name: "Renamed circle", shareMaterial: true });
    let circle = await t.query(api.circles.getCircle, { ...tunde, code: "KEEP12" });
    expect(circle.circle.name).toBe("Renamed circle");
    expect(circle.circle.sharedMaterialText).toBe(oldMaterial.trim());
    const newMaterial = "Ionisation energy rises across a period as nuclear charge increases. ".repeat(3);
    await t.mutation(api.circles.updateCircleSettings, { ...ada, code: "KEEP12", shareMaterial: true, sharedMaterialText: newMaterial, sharedMaterialName: "New notes" });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "KEEP12" });
    expect(circle.circle.sharedMaterialText).toContain("Ionisation energy");
    expect(circle.circle.sharedMaterialName).toBe("New notes");
  });
  test("account deletion needs password, transfers admin circle, deletes solo circle and all owned data", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    // Ada admins a shared circle and a solo circle, and joins Tunde's.
    await t.mutation(api.circles.createCircle, { ...ada, code: "DEL123", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "DEL123" });
    await t.mutation(api.circles.createCircle, { ...ada, code: "SOLO12", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.createCircle, { ...tunde, code: "TUN123", course: "MTH101", topic: "Integration", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...ada, code: "TUN123" });
    await t.mutation(api.circles.sendMessage, { ...ada, code: "DEL123", kind: "chat", text: "Ada message to delete" });
    await t.mutation(api.circles.sendMessage, { ...tunde, code: "DEL123", kind: "chat", text: "Tunde message stays" });
    const adaPost = await t.mutation(api.board.addResource, { ...ada, code: "DEL123", kind: "note", title: "Ada post", topic: "Periodicity" });
    const tundePost = await t.mutation(api.board.addResource, { ...tunde, code: "DEL123", kind: "note", title: "Tunde post", topic: "Periodicity" });
    await t.mutation(api.board.markResource, { ...ada, resourceId: tundePost.id, kind: "helpful" });
    await t.mutation(api.study.saveDiagnostic, {
      ...ada, course: "CHM101", topic: "Periodicity", customTopic: "", style: "worked-example",
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: "",
      answers: {}, scoreBefore: 50,
      plan: { minutes: 25, intensity: "steady", gapFocus: "weak parts", recovery: null, why: ["Fits today."], topic: "Periodicity", style: "worked-example", difficultyStart: 1, burnoutRisk: "low" },
      material: { name: "notes.txt", source: "paste", wordCount: 10, charCount: 60, contentHash: sha256Hex("delete me notes") },
    });
    await t.mutation(api.study.completeSession, {
      ...ada, code: "DEL123", clientSessionId: "del-1", course: "CHM101", topic: "Periodicity",
      minutes: 20, correct: 3, answered: 4, score: 75, energy: 3, stress: 2,
      fuzzy: "", reflection: "Clearer", completedAt: Date.now(),
    });
    const signedUp = await t.action(api.accounts.signUp, {
      ...ada, name: "Ada", email: "ada@example.com", password: "CircleFocus!42", materialSync: true,
    });
    const adaId = signedUp.user.id;
    const second = await t.action(api.accounts.logIn, { email: "ada@example.com", password: "CircleFocus!42" });

    // Wrong password deletes nothing.
    await expect(t.action(api.accounts.deleteAccount, {
      sessionToken: signedUp.sessionToken, password: "WrongFocus!42",
    })).rejects.toThrow(/not deleted/);
    await expect(t.query(api.study.getMyState, { sessionToken: signedUp.sessionToken })).resolves.toBeTruthy();

    const deleted = await t.action(api.accounts.deleteAccount, {
      sessionToken: signedUp.sessionToken, password: "CircleFocus!42",
    });
    expect(deleted.deleted).toBe(true);
    expect(deleted.circlesTransferred).toBe(1);
    expect(deleted.circlesDeleted).toBe(1);

    // Every session is dead and the account cannot sign in again.
    await expect(t.query(api.study.getMyState, { sessionToken: signedUp.sessionToken })).rejects.toThrow(/session has expired/);
    await expect(t.query(api.study.getMyState, { sessionToken: second.sessionToken })).rejects.toThrow(/session has expired/);
    await expect(t.action(api.accounts.logIn, { email: "ada@example.com", password: "CircleFocus!42" }))
      .rejects.toThrow(/Email or password is incorrect/);

    // Shared circle survives under Tunde, without Ada or her content.
    const circle = await t.query(api.circles.getCircle, { ...tunde, code: "DEL123" });
    expect(circle.members.map((member: any) => member.name)).toEqual(["Tunde"]);
    expect(circle.members[0].isAdmin).toBe(true);
    expect(circle.messages.some((message: any) => message.text.includes("Ada message"))).toBe(false);
    expect(circle.messages.some((message: any) => message.text.includes("Tunde message"))).toBe(true);
    expect(circle.resources.map((resource: any) => resource.title)).toEqual(["Tunde post"]);
    expect(circle.resources[0].helpfulCount).toBe(0);
    // Solo circle is gone, Tunde's own circle lost only Ada's membership.
    await expect(t.query(api.circles.getCircle, { ...tunde, code: "SOLO12" })).rejects.toThrow(/Join this circle first|Circle code was not found/);
    const tundeCircle = await t.query(api.circles.getCircle, { ...tunde, code: "TUN123" });
    expect(tundeCircle.members.map((member: any) => member.name)).toEqual(["Tunde"]);

    // No owned rows remain anywhere.
    await t.run(async (ctx: any) => {
      expect(await ctx.db.get(adaId)).toBeNull();
      for (const table of ["authSessions", "passwordResets", "emailVerifications", "diagnostics", "materials", "sessions", "progress", "circleMembers", "presence"]) {
        const rows = await ctx.db.query(table).collect();
        expect(rows.filter((row: any) => row.userId === adaId)).toEqual([]);
      }
      const messages = await ctx.db.query("messages").collect();
      expect(messages.filter((row: any) => row.userId === adaId || row.targetUserId === adaId)).toEqual([]);
      const resources = await ctx.db.query("resources").collect();
      expect(resources.filter((row: any) => row.ownerId === adaId)).toEqual([]);
      const circles = await ctx.db.query("circles").collect();
      expect(circles.filter((row: any) => row.ownerId === adaId)).toEqual([]);
      expect(circles.map((row: any) => row.code).sort()).toEqual(["DEL123", "TUN123"]);
    });

    // The email is free again for a fresh account.
    const again = await t.action(api.accounts.signUp, {
      guestId: "guest_ada_again_1234", guestToken: "ada-again-token-1234567890-abcdefgh",
      name: "Ada", email: "ada@example.com", password: "CircleFocus!42",
    });
    expect(again.user.email).toBe("ada@example.com");
    expect(again.user.id).not.toBe(adaId);
  });


  const bola = { guestId: "guest_bola_123456789", guestToken: "bola-token-1234567890-abcdefghijklm" };

  test("code collisions, previous code grace and archived reuse do not crash", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.circles.createCircle, { ...ada, code: "CODE12", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "CODE12" });
    await t.mutation(api.circles.resetCode, { ...ada, code: "CODE12", newCode: "CODE34" });
    // Previous code works for members during the grace window,
    // including board posts.
    const posted = await t.mutation(api.board.addResource, { ...tunde, code: "CODE12", kind: "note", title: "Grace post", topic: "Periodicity" });
    expect(posted.id).toBeTruthy();
    const heartbeat = await t.mutation(api.circles.heartbeat, { ...tunde, code: "CODE12", status: "ready", topic: "Periodicity", progress: 0, checkin: "" });
    expect(heartbeat.code).toBe("CODE34");
    // Joining with the old code never works.
    await t.mutation(api.identity.ensureGuest, { ...bola, name: "Bola", isGuest: true });
    await expect(t.mutation(api.circles.joinCircle, { ...bola, code: "CODE12" })).rejects.toThrow(/not found/);
    // After the grace window the old code is revoked for members too.
    await t.run(async (ctx: any) => {
      const rows = await ctx.db.query("circles").collect();
      for (const row of rows) if (row.code === "CODE34") await ctx.db.patch(row._id, { previousCodeExpiresAt: Date.now() - 1000 });
    });
    const stale = await t.mutation(api.circles.heartbeat, { ...tunde, code: "CODE12", status: "ready", topic: "Periodicity", progress: 0, checkin: "" });
    expect(stale.stale).toBe(true);
    await expect(t.mutation(api.circles.sendMessage, { ...tunde, code: "CODE12", kind: "chat", text: "old code" }))
      .rejects.toThrow(/not found/);
    // Duplicate archived rows with the same code/previousCode cannot
    // crash lookups, and the code can be reused after deletion.
    await t.mutation(api.circles.deleteCircle, { ...ada, code: "CODE34" });
    await t.run(async (ctx: any) => {
      const adaRow = (await ctx.db.query("users").collect()).find((u: any) => u.name === "Ada");
      await ctx.db.insert("circles", {
        code: "CODE34", previousCode: "CODE12", ownerId: adaRow._id, course: "OLD", topic: "Old",
        sharedTargetMinutes: 10, intensity: "steady", createdAt: Date.now() - 10000, updatedAt: Date.now() - 10000,
        archivedAt: Date.now() - 5000,
      });
    });
    const recreated = await t.mutation(api.circles.createCircle, { ...tunde, code: "CODE34", course: "MTH101", topic: "Integration", sharedTargetMinutes: 25, intensity: "steady" });
    expect(recreated.code).toBe("CODE34");
    const circle = await t.query(api.circles.getCircle, { ...tunde, code: "CODE34" });
    expect(circle.circle.course).toBe("MTH101");
    expect(circle.members.map((m: any) => m.name)).toEqual(["Tunde"]);
  });

  test("client message kinds, targeted privacy, heartbeat finished/version/paused, settings and start guards", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...bola, name: "Bola", isGuest: true });
    await t.mutation(api.circles.createCircle, { ...ada, code: "MSG123", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "MSG123" });
    await t.mutation(api.circles.joinCircle, { ...bola, code: "MSG123" });
    let circle = await t.query(api.circles.getCircle, { ...ada, code: "MSG123" });
    const tundeId = circle.members.find((m: any) => m.name === "Tunde").id;
    for (const kind of ["system", "done", "checkin"]) {
      await expect(t.mutation(api.circles.sendMessage, { ...ada, code: "MSG123", kind, text: "forged" })).rejects.toThrow();
    }
    await expect(t.mutation(api.circles.sendMessage, { ...ada, code: "MSG123", kind: "chat", text: "hi", targetUserId: tundeId }))
      .rejects.toThrow(/Only a nudge/);
    const adaId = circle.circle.ownerId;
    await expect(t.mutation(api.circles.sendMessage, { ...ada, code: "MSG123", kind: "nudge", text: "me", targetUserId: adaId }))
      .rejects.toThrow(/yourself/);
    await t.mutation(api.circles.sendMessage, { ...ada, code: "MSG123", kind: "nudge", text: "Private nudge for Tunde", targetUserId: tundeId });
    const bolaView = await t.query(api.circles.getCircle, { ...bola, code: "MSG123" });
    expect(bolaView.messages.some((m: any) => m.text.includes("Private nudge"))).toBe(false);
    expect(bolaView.activity.some((a: any) => a.text.includes("Private nudge"))).toBe(false);
    const tundeView = await t.query(api.circles.getCircle, { ...tunde, code: "MSG123" });
    expect(tundeView.messages.some((m: any) => m.text.includes("Private nudge"))).toBe(true);

    // Heartbeat cannot forge finished while idle or counting down.
    let beat = await t.mutation(api.circles.heartbeat, { ...tunde, code: "MSG123", status: "finished", topic: "Periodicity", progress: 100, checkin: "" });
    expect(beat.status).toBe("ready");
    expect(beat.progress).toBe(99);
    await t.mutation(api.circles.startTogether, { ...ada, code: "MSG123", delaySeconds: 10 });
    await expect(t.mutation(api.circles.startTogether, { ...ada, code: "MSG123", delaySeconds: 10 }))
      .rejects.toThrow(/countdown is already running/);
    await expect(t.mutation(api.circles.updateCircleSettings, { ...ada, code: "MSG123", name: "Nope" }))
      .rejects.toThrow(/End the circle session/);
    await t.mutation(api.circles.updateCircleSettings, { ...ada, code: "MSG123", pinnedAnnouncement: "Phones silent" });
    beat = await t.mutation(api.circles.heartbeat, { ...tunde, code: "MSG123", status: "finished", topic: "Periodicity", progress: 100, checkin: "" });
    expect(beat.status).toBe("ready");
    // Move the sitting to active: finished is legitimate now.
    await t.run(async (ctx: any) => {
      const rows = await ctx.db.query("circles").collect();
      for (const row of rows) if (row.code === "MSG123") await ctx.db.patch(row._id, { startTogetherAt: Date.now() - 60_000 });
    });
    await expect(t.mutation(api.circles.startTogether, { ...ada, code: "MSG123", delaySeconds: 10 }))
      .rejects.toThrow(/already active/);
    beat = await t.mutation(api.circles.heartbeat, { ...tunde, code: "MSG123", status: "finished", topic: "Periodicity", progress: 40, checkin: "" });
    expect(beat.status).toBe("finished");
    expect(beat.progress).toBe(100);
    await t.mutation(api.circles.endCircleSession, { ...ada, code: "MSG123" });

    // Version: a stale tab cannot overwrite newer presence. Paused sticks.
    beat = await t.mutation(api.circles.heartbeat, { ...tunde, code: "MSG123", status: "focusing", topic: "Periodicity", progress: 50, checkin: "", version: 10 });
    expect(beat.progress).toBe(50);
    beat = await t.mutation(api.circles.heartbeat, { ...tunde, code: "MSG123", status: "ready", topic: "Periodicity", progress: 0, checkin: "", version: 9 });
    expect(beat.staleVersion).toBe(true);
    expect(beat.status).toBe("focusing");
    expect(beat.progress).toBe(50);
    beat = await t.mutation(api.circles.heartbeat, { ...tunde, code: "MSG123", status: "paused", topic: "Periodicity", progress: 60, checkin: "", version: 11 });
    expect(beat.status).toBe("paused");
    circle = await t.query(api.circles.getCircle, { ...ada, code: "MSG123" });
    expect(circle.members.find((m: any) => m.name === "Tunde").status).toBe("paused");
    expect(circle.counts.members).toBe(3);
    expect(circle.truncated.messages).toBe(false);
  });

  test("shared material only for admin choice, blocked excluded, capacity floor", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...bola, name: "Bola", isGuest: true });
    await t.mutation(api.circles.createCircle, { ...ada, code: "MAT123", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady", capacity: 2 });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "MAT123" });
    await expect(t.mutation(api.circles.joinCircle, { ...bola, code: "MAT123" })).rejects.toThrow(/full/);
    await expect(t.mutation(api.circles.updateCircleSettings, { ...ada, code: "MAT123", capacity: 2 })).resolves.toBeTruthy();
    // Capacity cannot drop below current members (2 here, so use a
    // third member in a second circle to prove the floor).
    await t.mutation(api.circles.createCircle, { ...ada, code: "CAP123", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady", capacity: 12 });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "CAP123" });
    await t.mutation(api.circles.joinCircle, { ...bola, code: "CAP123" });
    await expect(t.mutation(api.circles.updateCircleSettings, { ...ada, code: "CAP123", capacity: 2 }))
      .rejects.toThrow(/below the 3 members/);

    await t.mutation(api.circles.updateMyCircleSetup, { ...tunde, code: "MAT123", minutes: 25, energy: 3, intensity: "steady", materialChoice: "mine" });
    await expect(t.mutation(api.circles.updateCircleSettings, { ...ada, code: "MAT123", shareMaterial: true, sharedMaterialText: "too short" }))
      .rejects.toThrow(/at least 120/);
    const material = "Atomic radius decreases across a period because effective nuclear charge rises while shielding changes slowly. ".repeat(3);
    await t.mutation(api.circles.updateCircleSettings, { ...ada, code: "MAT123", shareMaterial: true, sharedMaterialText: material, sharedMaterialName: "Secret notes" });
    let circle = await t.query(api.circles.getCircle, { ...tunde, code: "MAT123" });
    expect(circle.circle.sharedMaterialState).toBe("shared");
    expect(circle.circle.sharedMaterialText).toBe("");
    expect(circle.circle.sharedMaterialName).toBe("");
    circle = await t.query(api.circles.getCircle, { ...ada, code: "MAT123" });
    expect(circle.circle.sharedMaterialText).toContain("Atomic radius");
    expect(circle.circle.sharedMaterialName).toBe("Secret notes");
    // Settings save without text/name keeps both.
    await t.mutation(api.circles.updateCircleSettings, { ...ada, code: "MAT123", shareMaterial: true });
    circle = await t.query(api.circles.getCircle, { ...ada, code: "MAT123" });
    expect(circle.circle.sharedMaterialName).toBe("Secret notes");
    // Choosing admin material reveals it; blocking the sharer hides it again.
    await t.mutation(api.circles.updateMyCircleSetup, { ...tunde, code: "MAT123", minutes: 25, energy: 3, intensity: "steady", materialChoice: "admin" });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "MAT123" });
    expect(circle.circle.sharedMaterialText).toContain("Atomic radius");
    await t.mutation(api.circles.blockMember, { ...tunde, code: "MAT123", targetUserId: circle.circle.ownerId, blocked: true });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "MAT123" });
    expect(circle.circle.sharedMaterialText).toBe("");
    await t.mutation(api.circles.unblockMember, { ...tunde, targetUserId: circle.circle.ownerId });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "MAT123" });
    expect(circle.circle.sharedMaterialText).toContain("Atomic radius");
  });

  test("board explicit desired state, helpful no self, resolved owner/admin, private resources, counts from marks", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...bola, name: "Bola", isGuest: true });
    await t.mutation(api.circles.createCircle, { ...ada, code: "BRD123", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "BRD123" });
    await t.mutation(api.circles.joinCircle, { ...bola, code: "BRD123" });
    const tundePost = await t.mutation(api.board.addResource, { ...tunde, code: "BRD123", kind: "stuck", title: "Shielding", topic: "Periodicity" });
    await expect(t.mutation(api.board.markResource, { ...tunde, resourceId: tundePost.id, kind: "helpful", desired: true }))
      .rejects.toThrow(/your own post/);
    let mark = await t.mutation(api.board.markResource, { ...ada, resourceId: tundePost.id, kind: "helpful", desired: true });
    expect(mark).toMatchObject({ helpful: true, helpfulCount: 1 });
    mark = await t.mutation(api.board.markResource, { ...ada, resourceId: tundePost.id, kind: "helpful", desired: true });
    expect(mark.helpfulCount).toBe(1);
    // Stale stored counter is repaired from marks on read.
    await t.run(async (ctx: any) => { await ctx.db.patch(tundePost.id, { helpfulCount: 99 }); });
    let circle = await t.query(api.circles.getCircle, { ...ada, code: "BRD123" });
    expect(circle.resources.find((r: any) => r.id === tundePost.id).helpfulCount).toBe(1);
    mark = await t.mutation(api.board.markResource, { ...ada, resourceId: tundePost.id, kind: "helpful", desired: false });
    expect(mark).toMatchObject({ helpful: false, helpfulCount: 0 });
    mark = await t.mutation(api.board.markResource, { ...ada, resourceId: tundePost.id, kind: "helpful", desired: false });
    expect(mark.helpfulCount).toBe(0);
    // Resolved: Bola is neither owner nor admin.
    await expect(t.mutation(api.board.markResource, { ...bola, resourceId: tundePost.id, kind: "resolved", desired: true }))
      .rejects.toThrow(/post owner or the circle admin/);
    mark = await t.mutation(api.board.markResource, { ...ada, resourceId: tundePost.id, kind: "resolved", desired: true });
    expect(mark.resolved).toBe(true);
    mark = await t.mutation(api.board.markResource, { ...ada, resourceId: tundePost.id, kind: "resolved", desired: true });
    expect(mark.resolved).toBe(true);
    mark = await t.mutation(api.board.markResource, { ...tunde, resourceId: tundePost.id, kind: "resolved", desired: false });
    expect(mark.resolved).toBe(false);
    // Private resource returns in getMyState and only the owner marks it.
    const priv = await t.mutation(api.board.addResource, { ...ada, kind: "note", title: "My private note", topic: "Periodicity" });
    const state = await t.query(api.study.getMyState, ada);
    expect(state.privateResources.map((r: any) => r.title)).toContain("My private note");
    await expect(t.mutation(api.board.markResource, { ...tunde, resourceId: priv.id, kind: "resolved", desired: true }))
      .rejects.toThrow(/cannot change/);
    mark = await t.mutation(api.board.markResource, { ...ada, resourceId: priv.id, kind: "resolved", desired: true });
    expect(mark.resolved).toBe(true);
  });



  test("react report block guards, per-circle block, admin reports, unblock", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...bola, name: "Bola", isGuest: true });
    await t.mutation(api.circles.createCircle, { ...ada, code: "SAF123", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.createCircle, { ...ada, code: "SAF456", course: "MTH101", topic: "Integration", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "SAF123" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "SAF456" });
    await t.mutation(api.circles.sendMessage, { ...ada, code: "SAF123", kind: "chat", text: "Ada activity post" });
    let circle = await t.query(api.circles.getCircle, { ...tunde, code: "SAF123" });
    const adaId = circle.circle.ownerId;
    const tundeId = circle.members.find((m: any) => m.name === "Tunde").id;
    const activity = circle.activity.find((a: any) => a.text === "Ada activity post");
    await expect(t.mutation(api.circles.react, { ...tunde, code: "SAF123", targetType: "activity", targetId: activity.id, emoji: "not-an-emoji" }))
      .rejects.toThrow(/not available/);
    await expect(t.mutation(api.circles.react, { ...tunde, code: "SAF123", targetType: "activity", targetId: "made-up-id", emoji: "🔥" }))
      .rejects.toThrow(/not found/);
    await expect(t.mutation(api.circles.react, { ...ada, code: "SAF123", targetType: "activity", targetId: activity.id, emoji: "🔥" }))
      .rejects.toThrow(/your own post/);
    let reaction = await t.mutation(api.circles.react, { ...tunde, code: "SAF123", targetType: "activity", targetId: activity.id, emoji: "🔥" });
    expect(reaction.active).toBe(true);
    reaction = await t.mutation(api.circles.react, { ...tunde, code: "SAF123", targetType: "activity", targetId: activity.id, emoji: "🔥" });
    expect(reaction.active).toBe(false);

    await expect(t.mutation(api.circles.reportMember, { ...tunde, code: "SAF123", targetUserId: tundeId, reason: "self" }))
      .rejects.toThrow(/report yourself/);
    let report = await t.mutation(api.circles.reportMember, { ...tunde, code: "SAF123", targetUserId: adaId, reason: "Spam" });
    expect(report.duplicate).toBe(false);
    report = await t.mutation(api.circles.reportMember, { ...tunde, code: "SAF123", targetUserId: adaId, reason: "Spam again" });
    expect(report.duplicate).toBe(true);
    await expect(t.query(api.circles.getReports, { ...tunde, code: "SAF123" })).rejects.toThrow(/Only the circle admin/);
    const reports = await t.query(api.circles.getReports, { ...ada, code: "SAF123" });
    expect(reports.reports).toHaveLength(1);
    expect(reports.reports[0]).toMatchObject({ reporter: "Tunde", reported: "Ada", reason: "Spam" });

    await expect(t.mutation(api.circles.blockMember, { ...tunde, code: "SAF123", targetUserId: tundeId, blocked: true }))
      .rejects.toThrow(/block yourself/);
    const bolaState = await t.query(api.study.getMyState, bola);
    await expect(t.mutation(api.circles.blockMember, { ...tunde, code: "SAF123", targetUserId: bolaState.user.id, blocked: true }))
      .rejects.toThrow(/Join this circle first/);
    // Per-circle: blocking Ada in SAF123 does not hide her in SAF456,
    // and her notifications/resources are filtered in SAF123.
    await t.mutation(api.circles.sendMessage, { ...ada, code: "SAF123", kind: "nudge", text: "Nudge before block", targetUserId: tundeId });
    await t.mutation(api.board.addResource, { ...ada, code: "SAF123", kind: "note", title: "Ada board post", topic: "Periodicity" });
    await t.mutation(api.circles.blockMember, { ...tunde, code: "SAF123", targetUserId: adaId, blocked: true });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "SAF123" });
    expect(circle.members.map((m: any) => m.name)).toEqual(["Tunde"]);
    expect(circle.resources.some((r: any) => r.title === "Ada board post")).toBe(false);
    expect(circle.notifications.some((n: any) => n.text === "Nudge before block")).toBe(false);
    const other = await t.query(api.circles.getCircle, { ...tunde, code: "SAF456" });
    expect(other.members.map((m: any) => m.name).sort()).toEqual(["Ada", "Tunde"]);
    const blocks = await t.query(api.circles.myBlocks, tunde);
    expect(blocks.blocks).toHaveLength(1);
    expect(blocks.blocks[0].code).toBe("SAF123");
    await t.mutation(api.circles.unblockMember, { ...tunde, targetUserId: adaId });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "SAF123" });
    expect(circle.members.map((m: any) => m.name).sort()).toEqual(["Ada", "Tunde"]);
  });

  test("notifications per-circle filtering, terminal read, delete cleanup", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.circles.createCircle, { ...ada, code: "NOT123", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.createCircle, { ...ada, code: "NOT456", course: "MTH101", topic: "Integration", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "NOT123" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "NOT456" });
    const adaState = await t.query(api.study.getMyState, ada);
    const tundeState = await t.query(api.study.getMyState, tunde);
    await t.run(async (ctx: any) => {
      const circles = await ctx.db.query("circles").collect();
      const target = circles.find((c: any) => c.code === "NOT123");
      const other = circles.find((c: any) => c.code === "NOT456");
      for (let i = 0; i < 40; i++) {
        await ctx.db.insert("notifications", {
          circleId: other._id, fromUserId: adaState.user.id, toUserId: tundeState.user.id,
          kind: "encourage", text: `Other circle ${i}`, createdAt: Date.now() + i,
        });
      }
      await ctx.db.insert("notifications", {
        circleId: target._id, fromUserId: adaState.user.id, toUserId: tundeState.user.id,
        kind: "encourage", text: "Target circle note", createdAt: Date.now() - 1000,
      });
    });
    let circle = await t.query(api.circles.getCircle, { ...tunde, code: "NOT123" });
    expect(circle.notifications.some((n: any) => n.text === "Target circle note")).toBe(true);
    expect(circle.notifications.every((n: any) => !n.text.startsWith("Other circle"))).toBe(true);

    await t.mutation(api.circles.sendMessage, { ...ada, code: "NOT123", kind: "chat", text: "To be cleaned" });
    await t.mutation(api.board.addResource, { ...ada, code: "NOT123", kind: "note", title: "Clean me", topic: "Periodicity" });
    await t.mutation(api.circles.deleteCircle, { ...ada, code: "NOT123" });
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "NOT123" });
    expect(circle.deleted).toBe(true);
    const terminalId = circle.notifications[0].id;
    expect(circle.notifications[0].readAt).toBeNull();
    const marked = await t.mutation(api.circles.markNotificationRead, { ...tunde, code: "NOT123", notificationId: terminalId });
    expect(marked.read).toBe(true);
    circle = await t.query(api.circles.getCircle, { ...tunde, code: "NOT123" });
    expect(circle.notifications[0].readAt).toBeTruthy();
    const markedAll = await t.mutation(api.circles.markNotificationsRead, { ...tunde, code: "NOT123" });
    expect(markedAll.count).toBe(0);
    await t.run(async (ctx: any) => {
      const circles = await ctx.db.query("circles").collect();
      const deleted = circles.find((c: any) => c.code === "NOT123");
      for (const table of ["messages", "resources", "activity", "reactions", "reports", "circleMembers", "presence"]) {
        const rows = await ctx.db.query(table).collect();
        expect(rows.filter((row: any) => row.circleId === deleted._id)).toEqual([]);
      }
      const notes = (await ctx.db.query("notifications").collect())
        .filter((row: any) => row.circleId === deleted._id);
      expect(notes.every((row: any) => row.kind === "circle-deleted")).toBe(true);
      expect(notes.length).toBeGreaterThan(0);
    });
  });

  test("diagnostic stale save, report validation, material hash and deletion", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    const base: any = {
      ...ada, course: "CHM101", topic: "Periodicity", customTopic: "", style: "worked-example",
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: "",
      answers: {}, material: { name: "notes.txt", source: "paste", wordCount: 10, charCount: 60, contentHash: sha256Hex("diag notes") },
    };
    const savedAt = Date.now();
    const first = await t.mutation(api.study.saveDiagnostic, { ...base, clientSavedAt: savedAt });
    expect(first.stale).toBe(false);
    const duplicate = await t.mutation(api.study.saveDiagnostic, { ...base, course: "OTHER", clientSavedAt: savedAt });
    expect(duplicate.duplicate).toBe(true);
    const stale = await t.mutation(api.study.saveDiagnostic, { ...base, course: "STALE", clientSavedAt: savedAt - 60_000 });
    expect(stale.stale).toBe(true);
    let state = await t.query(api.study.getMyState, ada);
    expect(state.diagnostic.course).toBe("CHM101");
    expect(state.materials).toHaveLength(1);

    await expect(t.mutation(api.study.saveDiagnostic, {
      ...base, clientSavedAt: savedAt + 1000,
      diagReport: { total: 10, correct: 7, score: 99, weakTopics: [], strongTopics: [], recommendation: "standard", advice: "Go." },
    })).rejects.toThrow(/score does not match/);
    await expect(t.mutation(api.study.saveDiagnostic, {
      ...base, clientSavedAt: savedAt + 2000,
      aiQuestions: [{ q: "Q?", options: ["A", "B"], answer: 0 }],
    })).rejects.toThrow(/full set of 10/);
    await expect(t.mutation(api.study.saveDiagnostic, {
      ...base, clientSavedAt: savedAt + 3000,
      material: { name: "n.txt", source: "paste", wordCount: 2, charCount: 11, contentHash: sha256Hex("different!!"), text: "hello world" },
    })).rejects.toThrow(/hash does not match/);

    // Saving with no material deletes the synced material rows.
    await t.mutation(api.study.saveDiagnostic, {
      ...base, clientSavedAt: savedAt + 4000,
      material: { name: "", source: "none", wordCount: 0, charCount: 0, contentHash: sha256Hex("") },
    });
    state = await t.query(api.study.getMyState, ada);
    expect(state.materials).toEqual([]);
    // Explicit deleteMaterial also works.
    await t.mutation(api.study.saveDiagnostic, { ...base, clientSavedAt: savedAt + 5000 });
    const deleted = await t.mutation(api.study.deleteMaterial, ada);
    expect(deleted.deleted).toBe(1);
    state = await t.query(api.study.getMyState, ada);
    expect(state.materials).toEqual([]);
  });

  test("completeSession score consistency, mute, allFinished duplicate, progress totals", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    await t.mutation(api.circles.createCircle, { ...ada, code: "FIN123", course: "CHM101", topic: "Periodicity", sharedTargetMinutes: 25, intensity: "steady" });
    await t.mutation(api.circles.joinCircle, { ...tunde, code: "FIN123" });
    await t.mutation(api.circles.setMuted, { ...tunde, code: "FIN123", muted: true });
    const adaDone = await t.mutation(api.study.completeSession, {
      ...ada, code: "FIN123", clientSessionId: "fin-ada", course: "CHM101", topic: "Periodicity",
      minutes: 20, correct: 1, answered: 4, score: 100, energy: 3, stress: 2,
      fuzzy: "", reflection: "", completedAt: Date.now(),
    });
    expect(adaDone.allFinished).toBe(false);
    let state = await t.query(api.study.getMyState, ada);
    expect(state.sessions[0].score).toBe(25);
    let circle = await t.query(api.circles.getCircle, { ...tunde, code: "FIN123" });
    expect(circle.notifications.some((n: any) => n.kind === "session-finished")).toBe(false);
    const tundeArgs = {
      ...tunde, code: "FIN123", clientSessionId: "fin-tunde", course: "CHM101", topic: "Periodicity",
      minutes: 15, correct: 3, answered: 4, score: 75, energy: 3, stress: 2,
      fuzzy: "", reflection: "", completedAt: Date.now(),
    };
    const tundeDone = await t.mutation(api.study.completeSession, tundeArgs);
    expect(tundeDone.allFinished).toBe(true);
    const duplicate = await t.mutation(api.study.completeSession, tundeArgs);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.allFinished).toBe(true);
    expect(duplicate.progress.totalSessions).toBe(1);
    // Progress totals recompute from sessions even if the row drifted.
    await t.run(async (ctx: any) => {
      const rows = await ctx.db.query("progress").collect();
      for (const row of rows) await ctx.db.patch(row._id, { totalSessions: 99, totalMinutes: 9999 });
    });
    await t.mutation(api.study.completeSession, {
      ...ada, clientSessionId: "fin-ada-2", course: "CHM101", topic: "Periodicity",
      minutes: 10, correct: 2, answered: 2, energy: 3, stress: 2,
      fuzzy: "", reflection: "", completedAt: Date.now(),
    });
    state = await t.query(api.study.getMyState, ada);
    expect(state.progress.totalSessions).toBe(2);
    expect(state.progress.totalMinutes).toBe(30);
    circle = await t.query(api.circles.getCircle, { ...ada, code: "FIN123", timeZone: "Africa/Lagos" });
    expect(circle.circle.streak).toBeGreaterThanOrEqual(1);
    await expect(t.query(api.circles.getCircle, { ...ada, code: "FIN123", timeZone: "Not/AZone" }))
      .rejects.toThrow(/Time zone is invalid/);
  });

  test("completeSession rate limit by server time", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", isGuest: true });
    for (let i = 0; i < 20; i++) {
      await t.mutation(api.study.completeSession, {
        ...ada, clientSessionId: `rate-${i}`, course: "CHM101", topic: "Periodicity",
        minutes: 5, correct: 1, answered: 2, energy: 3, stress: 2,
        fuzzy: "", reflection: "", completedAt: Date.now() - i * 86_400_000 / 10,
      });
    }
    await expect(t.mutation(api.study.completeSession, {
      ...ada, clientSessionId: "rate-21", course: "CHM101", topic: "Periodicity",
      minutes: 5, correct: 1, answered: 2, energy: 3, stress: 2,
      fuzzy: "", reflection: "", completedAt: Date.now(),
    })).rejects.toThrow(/Too many sessions/);
    const duplicate = await t.mutation(api.study.completeSession, {
      ...ada, clientSessionId: "rate-0", course: "CHM101", topic: "Periodicity",
      minutes: 5, correct: 1, answered: 2, energy: 3, stress: 2,
      fuzzy: "", reflection: "", completedAt: Date.now(),
    });
    expect(duplicate.duplicate).toBe(true);
  });



  test("changePassword rate limit, same password, reset token revocation", async () => {
    const t = convexTest(schema, modules);
    const signedUp = await t.action(api.accounts.signUp, {
      ...ada, name: "Ada", email: "ada@example.com", password: "CircleFocus!42",
    });
    const resetToken = "c".repeat(64);
    await t.run(async (ctx: any) => {
      await ctx.db.insert("passwordResets", {
        userId: signedUp.user.id, tokenHash: sha256Hex(`studypulse-reset-v1:${resetToken}`),
        createdAt: Date.now(), expiresAt: Date.now() + 30 * 60 * 1000,
      });
    });
    await expect(t.action(api.accounts.changePassword, {
      sessionToken: signedUp.sessionToken, currentPassword: "CircleFocus!42", newPassword: "CircleFocus!42",
    })).rejects.toThrow(/different/);
    await t.action(api.accounts.changePassword, {
      sessionToken: signedUp.sessionToken, currentPassword: "CircleFocus!42", newPassword: "NewFocus!4242",
    });
    await expect(t.action(api.accounts.resetPassword, { token: resetToken, password: "OtherFocus!42" }))
      .rejects.toThrow(/invalid or has expired/);
    await expect(t.action(api.accounts.logIn, { email: "ada@example.com", password: "CircleFocus!42" }))
      .rejects.toThrow(/incorrect/);
    const login = await t.action(api.accounts.logIn, { email: "ada@example.com", password: "NewFocus!4242" });
    expect(login.user.id).toBe(signedUp.user.id);
    // Five wrong current passwords lock change-password guessing.
    for (let i = 0; i < 5; i++) {
      await expect(t.action(api.accounts.changePassword, {
        sessionToken: signedUp.sessionToken, currentPassword: "WrongFocus!42", newPassword: "AnotherFocus!42",
      })).rejects.toThrow(/Current password is incorrect/);
    }
    await expect(t.action(api.accounts.changePassword, {
      sessionToken: signedUp.sessionToken, currentPassword: "NewFocus!4242", newPassword: "AnotherFocus!42",
    })).rejects.toThrow(/Too many attempts/);
  });

  test("reset password policy uses email and name, clears login lock, squatting needs mailbox proof", async () => {
    const t = convexTest(schema, modules);
    const signedUp = await t.action(api.accounts.signUp, {
      ...ada, name: "Adaeze", email: "adaeze@example.com", password: "CircleFocus!42",
    });
    // A second signup with the same unverified email cannot take it
    // over; it is pointed at mailbox proof instead.
    await expect(t.action(api.accounts.signUp, {
      ...tunde, name: "Bola", email: "adaeze@example.com", password: "OwnerFocus!42",
    })).rejects.toThrow(/not confirmed.*Forgot password/);
    for (let i = 0; i < 5; i++) {
      await expect(t.action(api.accounts.logIn, { email: "adaeze@example.com", password: "WrongFocus!42" }))
        .rejects.toThrow(/incorrect/);
    }
    await expect(t.action(api.accounts.logIn, { email: "adaeze@example.com", password: "CircleFocus!42" }))
      .rejects.toThrow(/Too many attempts/);
    const token = "d".repeat(64);
    await t.run(async (ctx: any) => {
      await ctx.db.insert("passwordResets", {
        userId: signedUp.user.id, tokenHash: sha256Hex(`studypulse-reset-v1:${token}`),
        createdAt: Date.now(), expiresAt: Date.now() + 30 * 60 * 1000,
      });
    });
    await expect(t.action(api.accounts.resetPassword, { token, password: "AdaezeFocus!42" }))
      .rejects.toThrow(/must not contain your email name|must not contain your name/);
    const reset = await t.action(api.accounts.resetPassword, { token, password: "NewFocus!4242" });
    expect(reset.user.emailVerified).toBe(true);
    // Login lock cleared by the completed reset.
    const login = await t.action(api.accounts.logIn, { email: "adaeze@example.com", password: "NewFocus!4242" });
    expect(login.user.id).toBe(signedUp.user.id);
  });

  test("parallel login burst is reserved before password derivation", async () => {
    const t = convexTest(schema, modules);
    await t.action(api.accounts.signUp, {
      ...ada, name: "Ada", email: "ada@example.com", password: "CircleFocus!42",
    });
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => t.action(api.accounts.logIn, { email: "ada@example.com", password: "WrongFocus!42" })),
    );
    const messages = results.map((r: any) => String(r.reason?.message || r.reason || ""));
    const incorrect = messages.filter((m: string) => m.includes("incorrect")).length;
    const limited = messages.filter((m: string) => m.includes("Too many attempts")).length;
    expect(incorrect).toBeLessThanOrEqual(5);
    expect(limited).toBeGreaterThanOrEqual(5);
  });

  test("email provider failure burns no cooldown or allowance and reveals nothing", async () => {
    const t = convexTest(schema, modules);
    const oldEnv = { ...process.env };
    const oldFetch = globalThis.fetch;
    let fetchCalls = 0;
    let providerOk = false;
    process.env.STUDYPULSE_EMAIL_PROVIDER = "resend";
    process.env.RESEND_API_KEY = "test-resend-key";
    process.env.STUDYPULSE_EMAIL_FROM = "StudyPulse <hello@example.com>";
    process.env.STUDYPULSE_APP_URL = "https://studypulse-khaki.vercel.app";
    globalThis.fetch = (async () => {
      fetchCalls++;
      return { ok: providerOk, status: providerOk ? 200 : 500 };
    }) as any;
    try {
      const signedUp = await t.action(api.accounts.signUp, {
        ...ada, name: "Ada", email: "ada@example.com", password: "CircleFocus!42",
      });
      expect(signedUp.verificationEmail.sent).toBe(false);
      const callsAfterSignup = fetchCalls;
      // Immediate resend is not cooldown-blocked by the failed send.
      const resend = await t.action(api.accounts.resendVerificationEmail, { sessionToken: signedUp.sessionToken });
      expect(resend.sent).toBe(false);
      expect(resend.cooldownSeconds || 0).toBe(0);
      expect(fetchCalls).toBe(callsAfterSignup + 1);
      await t.run(async (ctx: any) => {
        expect(await ctx.db.query("emailVerifications").collect()).toEqual([]);
      });
      // Reset: existing and unknown emails get the identical answer,
      // and repeated provider failures never lock the allowance.
      const existing = await t.action(api.accounts.requestPasswordReset, { email: "ada@example.com" });
      const unknown = await t.action(api.accounts.requestPasswordReset, { email: "nobody@example.com" });
      expect(existing).toEqual(unknown);
      for (let i = 0; i < 4; i++) {
        const again = await t.action(api.accounts.requestPasswordReset, { email: "ada@example.com" });
        expect(again).toEqual(existing);
      }
      await t.run(async (ctx: any) => {
        expect(await ctx.db.query("passwordResets").collect()).toEqual([]);
      });
      providerOk = true;
      const sent = await t.action(api.accounts.requestPasswordReset, { email: "ada@example.com" });
      expect(sent).toEqual(existing);
      await t.run(async (ctx: any) => {
        expect(await ctx.db.query("passwordResets").collect()).toHaveLength(1);
      });
    } finally {
      globalThis.fetch = oldFetch;
      for (const key of ["STUDYPULSE_EMAIL_PROVIDER", "RESEND_API_KEY", "STUDYPULSE_EMAIL_FROM", "STUDYPULSE_APP_URL"]) {
        if (oldEnv[key] === undefined) delete process.env[key];
        else process.env[key] = oldEnv[key];
      }
    }
  });

  test("email send timeout, auth pruning, guest email stick, create and material quotas", async () => {
    const config = emailConfig({
      RESEND_API_KEY: "test-resend-key",
      STUDYPULSE_EMAIL_FROM: "StudyPulse <hello@example.com>",
    });
    await expect(sendEmail(config!, {
      toEmail: "ada@example.com", ...verificationEmail("Ada", "https://example.com/verify"),
    }, ((_url: string, init: any) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new Error("aborted")));
    })) as any, 10)).rejects.toThrow(/timed out/);

    const t = convexTest(schema, modules);
    const guest = await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", email: "first@example.com", isGuest: true });
    expect(guest.email).toBe("first@example.com");
    const stuck = await t.mutation(api.identity.ensureGuest, { ...ada, name: "Ada", email: "second@example.com", isGuest: true });
    expect(stuck.email).toBe("first@example.com");
    await expect(t.mutation(api.identity.ensureGuest, { ...bola, name: "!!!", isGuest: true }))
      .rejects.toThrow(/Name is required/);

    for (let i = 0; i < 5; i++) {
      await t.mutation(api.circles.createCircle, {
        ...ada, code: `QTA00${i}`, course: "CHM101", topic: "Periodicity",
        sharedTargetMinutes: 25, intensity: "steady",
      });
    }
    await expect(t.mutation(api.circles.createCircle, {
      ...ada, code: "QTA009", course: "CHM101", topic: "Periodicity",
      sharedTargetMinutes: 25, intensity: "steady",
    })).rejects.toThrow(/Too many circles created/);

    const base: any = {
      ...tunde, course: "CHM101", topic: "Periodicity", customTopic: "", style: "worked-example",
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: "", answers: {},
    };
    await t.mutation(api.identity.ensureGuest, { ...tunde, name: "Tunde", isGuest: true });
    for (let i = 0; i < 21; i++) {
      await t.mutation(api.study.saveDiagnostic, {
        ...base, clientSavedAt: Date.now() + i,
        material: { name: `n${i}.txt`, source: "paste", wordCount: 10, charCount: 60, contentHash: sha256Hex(`material-${i}`) },
      });
    }
    const state = await t.query(api.study.getMyState, tunde);
    expect(state.materials.length).toBeLessThanOrEqual(20);

    await t.run(async (ctx: any) => {
      const user = (await ctx.db.query("users").collect())[0];
      await ctx.db.insert("authSessions", {
        userId: user._id, tokenHash: "expired-session", createdAt: Date.now() - 10000,
        expiresAt: Date.now() - 1000, lastSeenAt: Date.now() - 10000,
      });
      await ctx.db.insert("passwordResets", {
        userId: user._id, tokenHash: "old-reset", createdAt: Date.now() - 8 * 86_400_000,
        expiresAt: Date.now() - 8 * 86_400_000,
      });
      await ctx.db.insert("authAttempts", {
        key: "old-attempt", kind: "login", count: 1,
        windowStartedAt: Date.now() - 8 * 86_400_000, updatedAt: Date.now() - 8 * 86_400_000,
      });
    });
    const pruned = await t.mutation(internal.accounts.pruneAuthData, {});
    expect(pruned.deleted).toBeGreaterThanOrEqual(3);
    await t.run(async (ctx: any) => {
      expect((await ctx.db.query("authSessions").collect()).some((r: any) => r.tokenHash === "expired-session")).toBe(false);
      expect((await ctx.db.query("passwordResets").collect()).some((r: any) => r.tokenHash === "old-reset")).toBe(false);
      expect((await ctx.db.query("authAttempts").collect()).some((r: any) => r.key === "old-attempt")).toBe(false);
    });
  });


});
