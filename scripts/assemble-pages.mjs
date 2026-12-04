import { cpSync } from "node:fs";

const root = new URL("../", import.meta.url);

for (const chapter of ["f117", "f35a", "f35b"]) {
  cpSync(new URL("apps/" + chapter + "/dist", root), new URL("dist/" + chapter, root), {
    recursive: true,
  });
}
