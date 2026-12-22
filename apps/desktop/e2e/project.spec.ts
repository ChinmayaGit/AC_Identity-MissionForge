import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { validateMission } from "@missionforge/mission-format";

const mock = fileURLToPath(new URL("./mock-tauri.js", import.meta.url));
let consoleErrors: string[];

test.beforeEach(async ({ page }) => {
  consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(e.message));
  await page.exposeFunction("__mfValidate", (m: unknown) => validateMission(m));
  await page.addInitScript({ path: mock });
  await page.goto("/");
});

test.afterEach(() => expect(consoleErrors).toEqual([]));

const setMock = (page: Page, key: string, value: string) =>
  page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [key, value]);

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).click();

async function createProject(page: Page, name: string, folder: string) {
  await setMock(page, "mock.nextFolder", folder);
  await page.getByPlaceholder("Project name").fill(name);
  await page.getByRole("button", { name: "Create…" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
}

test("welcome page with empty recent list", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "AC_Identity-MissionForge" })).toBeVisible();
  await expect(page.getByText("No recent projects.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create…" })).toBeDisabled();
});

test("create, edit, save, restart and reopen keeps the change", async ({ page }) => {
  await createProject(page, "Rooftops", "/work/rooftops");
  for (const panel of ["Hierarchy", "Viewport", "Inspector", "Mission panels"]) {
    await expect(page.getByLabel(panel, { exact: true })).toBeVisible();
  }

  await page.getByLabel("Project name").fill("Rooftops v2");
  await expect(page.getByRole("status")).toHaveText("Unsaved changes");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("status")).toHaveText("Saved");

  await page.getByRole("button", { name: "Close project" }).click();
  await page.reload(); // app restart
  await page.getByRole("button", { name: /Rooftops v2/ }).click();
  await expect(page.getByLabel("Project name")).toHaveValue("Rooftops v2");
  await expect(page.getByRole("status")).toHaveText("Saved");
});

test("open project via folder picker", async ({ page }) => {
  await createProject(page, "Alpha", "/work/alpha");
  await page.getByRole("button", { name: "Close project" }).click();
  await setMock(page, "mock.nextFolder", "/work/alpha");
  await page.getByRole("button", { name: "Open project…" }).click();
  await expect(page.locator(".topbar .title")).toHaveText("Alpha");
});

test("unsaved changes are kept when the user cancels closing", async ({ page }) => {
  await createProject(page, "Beta", "/work/beta");
  await page.getByLabel("Project name").fill("Beta edited");
  await setMock(page, "mock.ask", "no");
  await page.getByRole("button", { name: "Close project" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue("Beta edited");
  await setMock(page, "mock.ask", "yes");
  await page.getByRole("button", { name: "Close project" }).click();
  await expect(page.getByRole("heading", { name: "AC_Identity-MissionForge" })).toBeVisible();
});

test("errors show as notifications: existing project, missing recent", async ({ page }) => {
  await createProject(page, "Gamma", "/work/gamma");
  await page.getByRole("button", { name: "Close project" }).click();

  await setMock(page, "mock.nextFolder", "/work/gamma");
  await page.getByPlaceholder("Project name").fill("Again");
  await page.getByRole("button", { name: "Create…" }).click();
  await expect(page.getByRole("alert")).toContainText("already contains");

  // Project deleted on disk: opening it from recent fails and drops the entry.
  await page.evaluate(() => {
    const fs = JSON.parse(localStorage.getItem("mock.fs")!);
    delete fs.projects["/work/gamma"];
    localStorage.setItem("mock.fs", JSON.stringify(fs));
  });
  await page.getByRole("button", { name: /Gamma/ }).click();
  await expect(page.getByRole("alert")).toContainText("No MissionForge project");
  await expect(page.getByText("No recent projects.")).toBeVisible();
});

test("settings: theme persists across restart", async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Theme").selectOption("light");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("build a mission, save, restart and reopen it", async ({ page }) => {
  await createProject(page, "Missions", "/work/missions");
  await page.getByRole("button", { name: "New mission" }).click();
  await tab(page, "Mission");
  await expect(page.getByText("Mission is valid.")).toBeVisible();

  const details = page.getByLabel("Mission details");
  await details.getByLabel("Title", { exact: true }).fill("Tail the courier");

  await tab(page, "Entities");
  await page.getByRole("button", { name: "Add entity" }).click();
  await page.getByLabel("Entity id").nth(2).fill("courier");
  await page.getByLabel("Behaviour").nth(2).selectOption("walk-route");
  await page.getByLabel("Position x").nth(2).fill("25");

  await tab(page, "Objectives & end");
  await page.getByRole("button", { name: "Add objective" }).click();
  const obj = page.getByLabel("Objective objective-2");
  await obj.getByLabel("Objective type").selectOption("follow-npc");
  await obj.getByLabel("Objective title").fill("Follow the courier");
  await obj.getByLabel("Objective target").selectOption("courier");
  await expect(obj.getByRole("checkbox", { name: "objective-1" })).toBeChecked();
  await page.getByRole("button", { name: "Add fail condition" }).click();
  await tab(page, "Mission");
  await expect(page.getByText("Mission is valid.")).toBeVisible();

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.getByRole("button", { name: "Close project" }).click();
  await page.reload();
  await page.getByRole("button", { name: /Missions/ }).click();

  await expect(page.getByRole("button", { name: /Tail the courier/ })).toBeVisible();
  await page.getByRole("button", { name: /Tail the courier/ }).click();
  await tab(page, "Entities");
  await expect(page.getByLabel("Position x").nth(2)).toHaveValue("25");
  await tab(page, "Objectives & end");
  await expect(page.getByLabel("Objective objective-2").getByLabel("Objective target")).toHaveValue("courier");
});

test("invalid mission blocks saving; reference problems only warn", async ({ page }) => {
  await createProject(page, "Checks", "/work/checks");
  await page.getByRole("button", { name: "New mission" }).click();
  await tab(page, "Mission");

  await page.getByLabel("Mission details").getByLabel("Title", { exact: true }).fill("");
  await expect(page.getByText(/^Error:/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("fix mission errors");

  await page.getByLabel("Mission details").getByLabel("Title", { exact: true }).fill("Fixed");
  await tab(page, "Objectives & end");
  await page.getByRole("button", { name: "Remove objective" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled(); // no objectives = schema error

  await page.getByRole("button", { name: "Add objective" }).click();
  await page.getByRole("button", { name: "Add objective" }).click();
  await page.getByLabel("Objective objective-1").getByRole("checkbox", { name: "objective-2" }).check();
  await tab(page, "Mission");
  await expect(page.getByText("Warning: Objectives depend on each other in a loop")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
});

test("edits typed while a save is running are kept", async ({ page }) => {
  await createProject(page, "Slow", "/work/slow");
  await setMock(page, "mock.saveDelay", "800");
  await page.getByLabel("Project name").fill("Slow B");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("status")).toHaveText("Saving…");
  await page.getByLabel("Project name").fill("Slow C");
  await expect(page.getByRole("button", { name: "Save" })).toBeEnabled({ timeout: 3000 });
  await expect(page.getByLabel("Project name")).toHaveValue("Slow C");
  await expect(page.getByRole("status")).toHaveText("Unsaved changes");
});

test("AC Identity: build from the template, fix a rule, export", async ({ page }) => {
  await createProject(page, "Florence", "/work/florence");
  await page.getByRole("button", { name: "New AC Identity mission" }).click();
  await tab(page, "Start & scene");
  const check = page.getByLabel("AC Identity export check");
  await expect(check).toContainText("Ready to export as an AC Identity assassinate mission");

  // Breaking a game rule blocks the export: a civilian can't be an assassination target.
  await tab(page, "Entities");
  await page.getByLabel("Asset id").nth(1).fill("acid:courtesan");
  await tab(page, "Start & scene");
  await expect(check).toContainText("must be a fighter");
  await expect(page.getByRole("button", { name: "Export to AC Identity…" })).toBeDisabled();
  await tab(page, "Entities");
  await page.getByLabel("Asset id").nth(1).fill("acid:captain");

  // Changing the start point moves the player there.
  await tab(page, "Start & scene");
  await page.getByLabel("Scene").selectOption({ label: "Forlì, dusk" });
  await page.getByLabel("Start point").selectOption("East square market");
  await expect(check).toContainText("outside the tested area"); // NPCs still at the Florence spots
  await tab(page, "Entities");
  await expect(page.getByLabel("Position x").first()).toHaveValue("25");
  await tab(page, "Start & scene");

  await setMock(page, "mock.savePath", "/exports/ac_mission_1.json");
  await page.getByRole("button", { name: "Export to AC Identity…" }).click();
  await expect(page.getByText("Exported to /exports/ac_mission_1.json")).toBeVisible();

  const out = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("mock.fs")!).exports["/exports/ac_mission_1.json"]));
  expect(out).toMatchObject({
    missionId: "ac_mission_1", missionType: "assassinate", region: "Forli", mood: "Dusk",
    playerSpawn: { x: 25, y: 1, z: -16, rot: 90 },
    npcs: [
      { character: "captain", role: "target", y: 1, rot: 180 },
      { character: "brute", role: "guard" },
    ],
  });
});

test("asset library lists AC Identity characters and adds them to the mission", async ({ page }) => {
  await createProject(page, "Library", "/work/library");
  await page.getByRole("button", { name: "New mission" }).click();
  await expect(page.getByLabel("Asset library")).toContainText("Select an AC Identity mission");
  await expect(page.getByLabel("Viewport")).toContainText("Only AC Identity missions have a world to show");

  // the empty viewport offers the way in
  await page.getByRole("button", { name: "Load an AC Identity world" }).click();
  await expect(page.getByLabel("Viewport")).toContainText("Florence Palazzo, night");
  await expect(page.getByRole("button", { name: "Load an AC Identity world" })).toHaveCount(0);
  const library = page.getByLabel("Asset library");
  await expect(library.getByRole("listitem")).toHaveCount(13); // start, target area, zone, path, chest, 8 characters
  await library.getByRole("button", { name: "Add Doctor" }).click();

  // Piazza, east side: area x -4..4, z -2..12, ground height 0.5
  await tab(page, "Entities");
  await expect(page.getByLabel("Entity id").nth(3)).toHaveValue("doctor-1");
  await expect(page.getByLabel("Asset id").nth(3)).toHaveValue("acid:doctor");
  await expect(page.getByLabel("Position z").nth(3)).toHaveValue("5");
  await expect(page.getByLabel("Position y").nth(3)).toHaveValue("0.5");
  await tab(page, "Start & scene");
  await expect(page.getByLabel("AC Identity export check")).toContainText("Ready to export");
});

test("custom start: place mode, start and target area anywhere, people on roofs", async ({ page }) => {
  await createProject(page, "Custom", "/work/custom");
  await page.getByRole("button", { name: "New AC Identity mission" }).click();

  // Assets → Place arms a click-in-the-world mode; Esc leaves it.
  await page.getByLabel("Asset library").getByRole("button", { name: "Place Start point" }).click();
  await expect(page.getByLabel("Viewport")).toContainText("Click in the world to place the start");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Viewport")).not.toContainText("Click in the world");

  // Typed values: the start becomes custom and the player follows it.
  await tab(page, "Start & scene");
  await page.getByLabel("Start point").selectOption("Custom");
  await page.getByLabel("Start x").fill("12");
  await page.getByLabel("Start y").fill("9.2");
  await page.getByLabel("Area x from").fill("8");
  await page.getByLabel("Area x to").fill("20");
  const check = page.getByLabel("AC Identity export check");
  await expect(check).toContainText("Custom start point: not tested");
  await expect(check).toContainText("outside your target area");
  await tab(page, "Entities");
  await expect(page.getByLabel("Position x").nth(0)).toHaveValue("12");
  await expect(page.getByLabel("Position y").nth(0)).toHaveValue("9.2");

  // A guard on a roof keeps its height, with a reminder to check it in game.
  await page.getByLabel("Position y").nth(2).fill("9");
  await tab(page, "Start & scene");
  await expect(check).toContainText('"bodyguard" is 8.5 m above');
});

test("undo / redo with Cmd/Ctrl+Z; click-to-spawn mode; move / rotate gizmo modes", async ({ page }) => {
  await createProject(page, "Undo", "/work/undo");
  await page.getByRole("button", { name: "New AC Identity mission" }).click();
  const library = page.getByLabel("Asset library");
  await library.getByRole("button", { name: "Add Guard" }).click();
  await library.getByRole("button", { name: "Add Doctor" }).click();
  await tab(page, "Entities");
  await expect(page.getByLabel("Entity id")).toHaveCount(5);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByLabel("Entity id")).toHaveCount(4);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByLabel("Entity id")).toHaveCount(3);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(page.getByLabel("Entity id")).toHaveCount(4);

  // typing is one step, and undo works from inside a text field too
  const name = page.getByLabel("Entity id").nth(3);
  await name.fill("watch-captain");
  await page.waitForTimeout(600);
  await name.press("ControlOrMeta+z");
  await expect(page.getByLabel("Entity id").nth(3)).toHaveValue("guard-1");

  await tab(page, "Assets");
  await library.getByRole("button", { name: "Spawn Guard by clicking" }).click();
  await expect(page.getByLabel("Viewport")).toContainText("Click anywhere to spawn a Guard");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Viewport")).not.toContainText("Click anywhere");

  const gizmo = page.getByRole("group", { name: "Gizmo" });
  await page.keyboard.press("r");
  await expect(gizmo.getByRole("button", { name: "Rotate (R)" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("g");
  await expect(gizmo.getByRole("button", { name: "Move (G)" })).toHaveAttribute("aria-pressed", "true");
});

test("restricted zone and path stick: draw, attach to the target, guards follow, export check", async ({ page }) => {
  await createProject(page, "Routes", "/work/routes");
  await page.getByRole("button", { name: "New AC Identity mission" }).click();
  const library = page.getByLabel("Asset library");
  const viewport = page.getByLabel("Viewport");

  await library.getByRole("button", { name: "Draw restricted zone" }).click();
  await expect(viewport).toContainText("Click the corners of the restricted zone");
  await page.keyboard.press("Enter");
  await expect(viewport).not.toContainText("Click the corners");
  await library.getByRole("button", { name: "Draw path stick" }).click();
  await expect(viewport).toContainText("Click the points of the path stick");
  await page.keyboard.press("Escape");

  // both are listed in the world panel; without points the export leaves them out
  const inspector = page.getByLabel("Inspector");
  await tab(page, "Start & scene");
  const check = page.getByLabel("AC Identity export check");
  await expect(check).toContainText('Restricted zone "Restricted 1" needs at least 3 corners');
  await expect(check).toContainText('Path stick "Path 1" needs at least 2 points');

  await inspector.getByRole("button", { name: /Path 1/ }).click();
  const panel = page.getByLabel("Selected path stick");
  await panel.getByLabel("path stick name").fill("Palace round");
  await panel.getByLabel("Path attached to").selectOption("target");
  await panel.getByLabel("Bodyguard follows").check();
  await panel.getByLabel("Path speed").selectOption("run");
  await expect(panel).toContainText("0 points (needs 2)");
  await panel.getByRole("button", { name: "Add points by clicking" }).click();
  await expect(viewport).toContainText("Click the points of the path stick");
  await page.keyboard.press("Escape");

  // the bodyguard shows as a follower, the target as the leader
  await panel.getByRole("button", { name: "Deselect" }).click();
  await inspector.getByRole("button", { name: /Bodyguard/ }).click();
  await expect(page.getByLabel("Path stick follower")).toHaveValue("path-1");
  await page.getByLabel("Path stick follower").selectOption("");
  await inspector.getByRole("button", { name: "Deselect" }).click();
  await inspector.getByRole("button", { name: /Target/ }).first().click();
  await expect(inspector).toContainText("Leads path stick Palace round");

  // deleting the path removes it everywhere; undo brings it back
  await inspector.getByRole("button", { name: "Deselect" }).click();
  await inspector.getByRole("button", { name: /Palace round/ }).click();
  await page.getByLabel("Selected path stick").getByRole("button", { name: "Delete Palace round" }).click();
  await expect(inspector).not.toContainText("Palace round");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(inspector).toContainText("Palace round");
});

test("objective list: quick-add a kill, stage it after the first, link the next mission", async ({ page }) => {
  await createProject(page, "Stages", "/work/stages");
  await page.getByRole("button", { name: "New AC Identity mission" }).click();
  const inspector = page.getByLabel("Inspector");
  await expect(page.getByLabel("Asset library")).toContainText("Chest");

  await inspector.getByRole("button", { name: /Bodyguard/ }).click();
  await inspector.getByLabel("Add objective").getByRole("button", { name: "Kill" }).click();
  await expect(inspector).toContainText("Target of: Kill Bodyguard");

  await tab(page, "Start & scene");
  const check = page.getByLabel("AC Identity export check");
  await expect(check).toContainText("Ready to export as an AC Identity assassinate mission.");
  await page.getByLabel("Next mission").fill("part_two");
  await expect(check).toContainText("assassinate mission, then part_two.");

  // depends on the first objective: a second stage
  await tab(page, "Objectives & end");
  await page.getByLabel(/Objective kill-bodyguard/).getByRole("checkbox").first().check();
  await tab(page, "Start & scene");
  await expect(check).toContainText("mission with 2 objectives in 2 stage(s), then part_two.");

  await page.getByLabel("Next mission").fill("Bad id!");
  await expect(check).toContainText('Next mission "Bad id!" must be another mission');
});

test("3D view: scene overlay, inspector edits the selected person", async ({ page }) => {
  await createProject(page, "World", "/work/world");
  await page.getByRole("button", { name: "New AC Identity mission" }).click();
  const viewport = page.getByLabel("Viewport");
  await expect(viewport.locator("canvas")).toBeVisible();
  await expect(viewport).toContainText("Florence Palazzo, night · Piazza, east side");
  await expect(viewport).toContainText("not extracted yet"); // the mock has no world files

  // Nothing selected: world summary on the right.
  const inspector = page.getByLabel("Inspector");
  await expect(inspector).toContainText("1 target · 1 guard");
  await inspector.getByRole("button", { name: /Bodyguard/ }).click();

  // Selected: edit it in the inspector; the bottom table and export follow.
  await expect(inspector.getByLabel("Selected entity")).toBeVisible();
  await expect(inspector).toContainText("Game role: guard");
  await inspector.getByLabel("Selected character").selectOption({ label: "Doctor" });
  await expect(inspector).toContainText("Game role: civilian");
  await inspector.getByLabel("Selected position x").fill("2");
  await tab(page, "Entities");
  const table = page.getByRole("tabpanel");
  await expect(table.getByLabel("Asset id").nth(2)).toHaveValue("acid:doctor");
  await expect(table.getByLabel("Position x").nth(2)).toHaveValue("2");
  await inspector.getByRole("button", { name: "Deselect" }).click();
  await expect(inspector).toContainText("1 target · 1 civilian");
});

test("app CSP lets three.js load the world's embedded textures", () => {
  // In the macOS app GLTFLoader decodes embedded images with fetch(blob:) (ImageBitmapLoader): without blob: in
  // connect-src every texture is refused and the world renders white. The dev server used by these tests has no CSP.
  const csp: string = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8")).app.security.csp;
  const directive = (name: string) => csp.split(";").map((d) => d.trim().split(/\s+/)).find((d) => d[0] === name) ?? [];
  expect(directive("connect-src")).toContain("blob:");
  expect(directive("img-src")).toContain("blob:");
});
