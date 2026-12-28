// Runs as npm's "version" lifecycle hook, after package.json has been bumped:
// copies the new version into CARD_VERSION, which the card logs in the browser.
import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const file = "src/shift-calendar-card.ts";
const pattern = /^const CARD_VERSION = ".*";$/m;

const source = readFileSync(file, "utf8");
if (!pattern.test(source)) {
  console.error(`CARD_VERSION not found in ${file}`);
  process.exit(1);
}
writeFileSync(file, source.replace(pattern, `const CARD_VERSION = "${version}";`));
