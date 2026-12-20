const { app, BrowserWindow } = require("electron");
const { readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const run = process.argv[2];
app.commandLine.appendSwitch("noerrdialogs");
app.on("render-process-gone", (_event, _contents, details) => console.error(details));
app.setPath("userData", path.join(run, "profile"));
app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    await win.loadFile(path.join(run, "paint.html"));
    const report = [];
    for (const entry of JSON.parse(readFileSync(path.join(run, "cases.json"), "utf8"))) {
      const prefix = path.join(run, entry.id);
      const data = JSON.parse(readFileSync(`${prefix}.json`, "utf8"));
      for (const ext of ["rgba", "hits"])
        data[ext] = readFileSync(`${prefix}.${ext}`).toString("base64");
      const result = await win.webContents.executeJavaScript(
        `window.measureTown(${JSON.stringify(data)})`,
      );
      for (const key of ["ref", "rust", "diff"])
        writeFileSync(`${prefix}-${key}.png`, Buffer.from(result[key], "base64"));
      report.push({ ...entry, ...result.stats });
    }
    writeFileSync(
      path.join(run, "report.json"),
      JSON.stringify({ electron: process.versions.electron, cases: report }, null, 2),
    );
    const frames = report.map((row) => {
      const image = (suffix) =>
        `data:image/png;base64,${readFileSync(path.join(run, `${row.id}-${suffix}.png`)).toString("base64")}`;
      return { ...row, ref: image("ref"), rust: image("rust"), diff: image("diff") };
    });
    const page = readFileSync(path.join(__dirname, "study.html"), "utf8");
    writeFileSync(
      path.join(run, "index.html"),
      page.replace('"STEAD_TOWN_FRAMES"', () => JSON.stringify(frames).replaceAll("<", "\\u003c")),
    );
    console.log("Town comparison", path.join(run, "index.html"));
    // Keep the evidence even on failure. Allow minor differences from Canvas
    // coverage at oblique angles, but never tolerate a missing resident.
    const failed = report.filter(
      (row) =>
        row.figures.length !== row.expected ||
        row.residents !== row.figures.length ||
        (["diagonal", "retina", "day", "lantern"].includes(row.id) && row.covered > 0) ||
        row.visible > row.pixels * 0.005 ||
        row.bodyExact !== row.body ||
        row.structureDiff > row.structure * 0.03,
    );
    if (failed.length)
      throw new Error(`Town parity failed for ${failed.map((row) => row.id).join(", ")}`);
    win.destroy();
    app.quit();
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
