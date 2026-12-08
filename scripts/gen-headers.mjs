import { writeFileSync } from "node:fs";
import { renderHeadersFile } from "../server/lib/security-headers.mjs";
writeFileSync(new URL("../web/_headers", import.meta.url), renderHeadersFile());
console.log("wrote web/_headers");
