/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { sha256Hex } from "./lib/sha256";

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
});
