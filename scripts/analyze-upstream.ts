import { readdir, readFile, mkdir, writeFile } from "node:fs/promises"
import { join, relative } from "node:path"

const root = process.cwd()
const tuiRoot = join(root, ".upstream/opencode/packages/tui")
const out = join(root, "artifacts")

async function walk(directory: string): Promise<string[]> {
  const result: string[] = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) result.push(...await walk(path))
    else if (/\.(?:ts|tsx|mts|cts)$/.test(entry.name)) result.push(path)
  }
  return result
}

const hits: Array<{ file: string; source: string; clause: string }> = []
const processUses: Array<{ file: string; lines: number[] }> = []
for (const path of await walk(join(tuiRoot, "src"))) {
  const content = await readFile(path, "utf8")
  const file = relative(tuiRoot, path)
  for (const match of content.matchAll(/import\s+([\s\S]*?)\s+from\s+["']([^"']+)["']/g)) {
    const clause = match[1]?.trim() ?? ""
    const source = match[2] ?? ""
    if (source.startsWith("@opentui/") || source.startsWith("@opencode-ai/") || source === "solid-js" || source.startsWith("node:")) {
      hits.push({ file, source, clause })
    }
  }
  const lines = content.split("\n").flatMap((line, index) => /\bprocess\b/.test(line) ? [index + 1] : [])
  if (lines.length) processUses.push({ file, lines })
}

const bySource: Record<string, string[]> = {}
for (const hit of hits) {
  const list = bySource[hit.source] ??= []
  list.push(`${hit.file}: ${hit.clause}`)
}
for (const value of Object.values(bySource)) value.sort()
const report = {
  generatedAt: new Date().toISOString(),
  opencode: (await readFile(".upstream/opencode.sha", "utf8")).trim(),
  opentui: (await readFile(".upstream/opentui.sha", "utf8")).trim(),
  sourceFiles: (await walk(join(tuiRoot, "src"))).length,
  imports: bySource,
  processUses,
}
await mkdir(out, { recursive: true })
await writeFile(join(out, "inventory.json"), JSON.stringify(report, null, 2) + "\n")
const md = [
  "# Upstream inventory",
  "",
  `OpenCode: \`${report.opencode}\``,
  `OpenTUI: \`${report.opentui}\``,
  `TUI source files: ${report.sourceFiles}`,
  "",
  ...Object.entries(bySource).flatMap(([source, entries]) => [
    `## \`${source}\``,
    "",
    ...entries.map((entry) => `- ${entry}`),
    "",
  ]),
  `Files referencing process: ${processUses.length}`,
].join("\n")
await writeFile(join(out, "inventory.md"), md + "\n")
console.log(md)
