// Ausführlicher Test des Redaktionssystems (/verwaltung/, Sveltia CMS) – ohne GitHub-Anmeldung:
// Das CMS arbeitet mit „Work with Local Repository“ auf einer Kopie von daten/*.json im Browser-Speicher (OPFS).
// Ablauf: Datum der nächsten Auktion ändern → neues Vorschau-Bild hochladen und anlegen → speichern →
// gespeicherte Dateien prüfen → Startseite mit diesen Daten anzeigen (Raster, Laufband, Vergrößerung).
// Das Repo selbst wird nicht verändert.
// Aufruf:  node tools/cms-test.mjs [ausgabeordner]
// Braucht Playwright (in der Cloud-Sitzung vorinstalliert; lokal: npm i -g playwright && npx playwright install chromium).
// Ohne Zugriff auf unpkg: HS_SVELTIA=<pfad zu @sveltia/cms/dist> (z. B. aus „npm pack @sveltia/cms@0.265.2“).
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve, extname } from "node:path";
import { tmpdir } from "node:os";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = resolve(import.meta.dirname, "..");
const out = resolve(process.argv[2] || join(tmpdir(), "hs-cms-test"));
mkdirSync(out, { recursive: true });
const sveltiaDir = process.env.HS_SVELTIA;
const TESTBILD = join(root, "bilder/katalog/taxi-1200.jpg");

// Webserver: Repo-Dateien, auf Wunsch überschrieben durch das, was das CMS gespeichert hat
const over = {};
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".yml": "text/yaml", ".webp": "image/webp", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2" };
const server = createServer((q, r) => {
  let p = decodeURIComponent(q.url.split("?")[0]);
  if (p.endsWith("/")) p += "index.html";
  const body = over[p] ?? (() => { try { return readFileSync(join(root, p)); } catch { return null; } })();
  if (body == null) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { "content-type": types[extname(p)] || "image/jpeg" });
  r.end(body);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;

let fehler = 0;
const ok = (cond, text) => { console.log((cond ? "✓ " : "✗ ") + text); if (!cond) fehler++; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
if (sveltiaDir) {
  await ctx.route("https://unpkg.com/**", (rt) => {
    const f = join(sveltiaDir, new URL(rt.request().url()).pathname.replace(/^\/@sveltia\/cms@[^/]+\/dist\//, ""));
    existsSync(f) ? rt.fulfill({ path: f, contentType: "text/javascript" }) : rt.abort();
  });
}
// Ordnerauswahl beim „Local Repository“ durch eine vorbereitete Kopie im Browser-Speicher ersetzen
await ctx.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("repo"); });
const p = await ctx.newPage();
const seitenfehler = [];
p.on("pageerror", (e) => seitenfehler.push(e.message));

await p.goto(base + "verwaltung/");
const dateien = { ".git/HEAD": "ref: refs/heads/main\n", ".git/config": '[remote "origin"]\n\turl = https://github.com/MOE8212/Auktionshaus.git\n', "bilder/uploads/.gitkeep": "" };
for (const f of readdirSync(join(root, "daten"))) dateien["daten/" + f] = readFileSync(join(root, "daten", f), "utf8");
await p.evaluate(async (files) => {
  const r = await navigator.storage.getDirectory();
  try { await r.removeEntry("repo", { recursive: true }); } catch {}
  const repo = await r.getDirectoryHandle("repo", { create: true });
  for (const [k, v] of Object.entries(files)) {
    const parts = k.split("/"); let d = repo;
    for (const x of parts.slice(0, -1)) d = await d.getDirectoryHandle(x, { create: true });
    const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable(); await w.write(v); await w.close();
  }
}, dateien);
const lies = (k) => p.evaluate(async (k) => {
  let d = await (await navigator.storage.getDirectory()).getDirectoryHandle("repo"); const ps = k.split("/");
  for (const x of ps.slice(0, -1)) d = await d.getDirectoryHandle(x);
  return new Uint8Array(await (await (await d.getFileHandle(ps.at(-1))).getFile()).arrayBuffer());
}, k).then((a) => Buffer.from(Object.values(a)));
const liste = (k) => p.evaluate(async (k) => {
  let d = await (await navigator.storage.getDirectory()).getDirectoryHandle("repo"); for (const x of k.split("/")) d = await d.getDirectoryHandle(x);
  const o = []; for await (const [n] of d.entries()) o.push(n); return o;
}, k);

try {
  await p.getByText("Work with Local Repository").click({ timeout: 20000 });
  await p.getByText("Vorschau-Bilder (Laufband + Bildraster)").waitFor({ timeout: 20000 });
  ok(true, "CMS geladen, Sammlung „Startseite“ mit allen Einträgen sichtbar");

  // 1) Nächste Auktion: Datum ändern
  await p.evaluate(() => { location.hash = "#/collections/startseite/entries/vorschau"; });
  const datum = p.getByRole("textbox", { name: /Datum \(wie angezeigt\)/ }).first();
  await datum.waitFor({ timeout: 15000 });
  await datum.fill("19.–20. März 2027");
  await p.getByRole("button", { name: /^Save/ }).first().click();
  await p.waitForTimeout(3000);
  const v = JSON.parse(await lies("daten/vorschau.json"));
  ok(v.auktion_datum === "19.–20. März 2027" && v.objekte?.length > 0, `vorschau.json gespeichert (Datum „${v.auktion_datum}“, ${v.objekte?.length} Hero-Objekte)`);
  await p.screenshot({ path: join(out, "cms-vorschau.png") });

  // 2) Vorschau-Bilder: neues Bild hochladen und mit Bezeichnung anlegen
  await p.evaluate(() => { location.hash = "#/collections/startseite/entries/katalog"; });
  const vorher = JSON.parse(readFileSync(join(root, "daten/katalog.json"), "utf8")).bilder.length;
  await p.getByRole("button", { name: /Add/ }).last().click({ timeout: 15000 });
  await p.waitForTimeout(800);
  await p.getByRole("button", { name: "Browse" }).last().click();
  await p.locator("[role=dialog] input[type=file]").last().setInputFiles(TESTBILD);
  await p.waitForTimeout(3000);
  await p.locator("[role=dialog]").last().getByRole("button", { name: /Insert/ }).click();
  await p.waitForTimeout(1000);
  await p.getByRole("textbox", { name: /Bezeichnung/ }).last().fill("Test-Objekt Upload");
  await p.getByRole("textbox", { name: /Los-Nr/ }).last().fill("999");
  await p.getByRole("textbox", { name: /Ausruf/ }).last().fill("€ 1.234");
  await p.screenshot({ path: join(out, "cms-katalog.png") });
  await p.getByRole("button", { name: /^Save/ }).first().click();
  await p.waitForTimeout(5000);
  const k = JSON.parse(await lies("daten/katalog.json"));
  const neu = k.bilder.at(-1);
  ok(k.bilder.length === vorher + 1 && neu.titel === "Test-Objekt Upload", `katalog.json gespeichert (${k.bilder.length} Bilder, neu: ${JSON.stringify(neu)})`);
  const uploads = (await liste("bilder/uploads")).filter((n) => n !== ".gitkeep");
  ok(uploads.length === 1 && uploads[0].endsWith(".webp"), `Upload als WebP abgelegt: bilder/uploads/${uploads[0]}`);

  // 3) Startseite mit den gespeicherten Daten
  over["/daten/vorschau.json"] = JSON.stringify(v);
  over["/daten/katalog.json"] = JSON.stringify(k);
  over["/bilder/uploads/" + uploads[0]] = await lies("bilder/uploads/" + uploads[0]);
  const s = await ctx.newPage();
  s.on("pageerror", (e) => seitenfehler.push(e.message));
  await s.goto(base + "index.html");
  await s.waitForTimeout(1500);
  const info = await s.evaluate(() => ({
    datum: document.querySelector("[data-v=auktion_datum]")?.textContent,
    raster: document.querySelectorAll(".vg-i").length,
    laufband: document.querySelector(".hs-lots-set")?.children.length,
  }));
  ok(info.datum === v.auktion_datum, `Startseite zeigt das neue Datum („${info.datum}“)`);
  ok(info.raster === k.bilder.length, `Raster zeigt alle ${info.raster} Bilder`);
  ok(info.laufband === k.bilder.filter((b) => b.titel).length, `Laufband zeigt die ${info.laufband} Bilder mit Bezeichnung`);
  const letztes = s.locator(".vg-i").last();
  await letztes.scrollIntoViewIfNeeded();
  await s.waitForTimeout(800);
  const w = await letztes.locator("img").evaluate((i) => i.naturalWidth);
  ok(w > 0, `hochgeladenes Bild erscheint im Raster (${w} px breit)`);
  await letztes.click();
  await s.waitForTimeout(900);
  const cap = await s.locator(".lb-cap").textContent();
  ok(/Test-Objekt Upload/.test(cap), `Vergrößerung zeigt das neue Bild mit Text („${cap}“)`);
  await s.screenshot({ path: join(out, "startseite-mit-cms-daten.png") });
} catch (e) {
  ok(false, "Test abgebrochen: " + e.message.split("\n")[0]);
  await p.screenshot({ path: join(out, "cms-fehler.png") });
}
ok(!seitenfehler.length, "keine Skriptfehler" + (seitenfehler.length ? ": " + seitenfehler.join(" | ") : ""));
writeFileSync(join(out, "ergebnis.txt"), fehler ? "Fehler\n" : "OK\n");
await browser.close();
server.close();
console.log(fehler ? `\n${fehler} Problem(e) gefunden.` : "\nCMS-Test bestanden.");
process.exit(fehler ? 1 : 0);
